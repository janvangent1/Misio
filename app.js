"use strict";

const GRID = 20;
const MIN_SIZE = 40;
const STUB = 28;
const SVGNS = "http://www.w3.org/2000/svg";
const PORTS = ["top", "right", "bottom", "left"];
const PORT_VECTOR = {
  top: [0, -1],
  right: [1, 0],
  bottom: [0, 1],
  left: [-1, 0],
  p1: [0, 1],
  p2: [0, -1],
  p3: [0, 1],
  p4: [0, -1],
  p5: [0, 1],
};
const FLOW_MASTERS = [
  { type: "terminator", name: "Start / end", w: 160, h: 64, text: "Start", category: "standard" },
  { type: "process", name: "Process", w: 160, h: 80, text: "Process" },
  { type: "decision", name: "Decision", w: 150, h: 110, text: "Decision" },
  { type: "subprocess", name: "Subprocess", w: 170, h: 80, text: "Subprocess" },
  { type: "document", name: "Document", w: 150, h: 96, text: "Document" },
  { type: "data", name: "Data", w: 160, h: 72, text: "Data" },
  { type: "database", name: "Database", w: 120, h: 100, text: "Database" },
  { type: "preparation", name: "Preparation", w: 160, h: 72, text: "Prepare" },
  { type: "manual", name: "Manual input", w: 160, h: 76, text: "Manual" },
  { type: "delay", name: "Delay", w: 140, h: 64, text: "Wait" },
  { type: "offpage", name: "Off-page", w: 140, h: 64, text: "Page" },
  { type: "onpage", name: "On-page", w: 72, h: 72, text: "1" },
  { type: "text", name: "Text", w: 140, h: 48, text: "Text", category: "standard" },
  { type: "bus", name: "Bus", w: 360, h: 40, text: "", category: "arei-boards" },
];
const MASTERS = FLOW_MASTERS.concat(
  window.MisioArei.masters,
  window.MisioNetwork.masters,
  window.MisioVehicle.masters,
  window.MisioAir.masters,
  window.MisioWater.masters,
);
const TYPES = new Set(MASTERS.map((master) => master.type));
let customLibrary = [];
let symbolAdmin = false;
TYPES.add("legend");
TYPES.add("lane");
const LEGEND_PAD = 14;
const LEGEND_ICON = 28;
const LEGEND_ROW = 36;
const LEGEND_TITLE = 22;
const LEGEND_GAP = 10;

const svg = document.getElementById("canvas");
const wrap = document.getElementById("canvas-wrap");
const mastersEl = document.getElementById("masters");
const textarea = document.getElementById("text-editor");
const statusEl = document.getElementById("status");
const confirmBar = document.getElementById("confirm");
const fileInput = document.getElementById("file-input");
const zoomLabel = document.getElementById("zoom-label");
const undoButton = document.getElementById("undo");
const redoButton = document.getElementById("redo");
const saveButton = document.getElementById("save-doc");
const formatButton = document.getElementById("format");
const selectButton = document.getElementById("tool-select");
const connectButton = document.getElementById("tool-connect");
const busButton = document.getElementById("tool-bus");
const endsSelect = document.getElementById("connector-ends");
const shapeSearch = document.getElementById("shape-search");
const laneColorWrap = document.getElementById("lane-color-wrap");
const laneColorInput = document.getElementById("lane-color");
const laneSwatches = [...document.querySelectorAll(".lane-swatch")];
const connectorColorWrap = document.getElementById("connector-color-wrap");
const connectorColorInput = document.getElementById("connector-color");
const connectorSwatches = [...document.querySelectorAll(".connector-swatch")];
const connectorInkInput = document.getElementById("connector-ink");
const connectorInkSwatches = [...document.querySelectorAll(".connector-ink")];
const shapeColorWrap = document.getElementById("shape-color-wrap");
const shapeFillInput = document.getElementById("shape-fill");
const shapeLineInput = document.getElementById("shape-line");
const shapeInkInput = document.getElementById("shape-ink");
const shapeSwatches = [...document.querySelectorAll(".shape-swatch")];
const lineSwatches = [...document.querySelectorAll(".line-swatch")];
const textSwatches = [...document.querySelectorAll(".text-swatch")];
const decisionSide = document.getElementById("decision-side");
const decisionSideButtons = [...document.querySelectorAll("#decision-side button")];
let colorBefore = null;

const measureCtx = document.createElement("canvas").getContext("2d");

const state = {
  doc: { name: "Page 1", shapes: [], connectors: [], background: null },
  pages: [],
  page: 0,
  renamingPage: -1,
  nextId: 1,
  selection: null,
  tool: "select",
  view: { x: 48, y: 48, scale: 1 },
  past: [],
  future: [],
  savedSnapshot: "",
  hover: null,
  gesture: null,
  editor: null,
  spaceDown: false,
  lang: storedLanguage(),
  snap: storedSnap(),
  connectorEnds: "auto",
  clipboard: null,
  format: null,
  fileName: "",
};
state.doc.name = ui("page-name", { n: 1 });
state.pages = [state.doc];

let statusTimer = 0;
let lastDownload = null;

function el(name, attrs, parent) {
  const node = document.createElementNS(SVGNS, name);
  for (const [key, value] of Object.entries(attrs || {})) {
    if (value != null) node.setAttribute(key, String(value));
  }
  if (parent) parent.appendChild(node);
  return node;
}

function storedSnap() {
  try {
    return localStorage.getItem("misio-snap") !== "off";
  } catch (error) {
    return true;
  }
}

function storedLanguage() {
  try {
    const saved = localStorage.getItem("misio-lang");
    if (saved === "nl" || saved === "fr" || saved === "en") return saved;
  } catch (error) {
    return "en";
  }
  return "en";
}

function labelFor(key) {
  const table = (window.MisioLang && window.MisioLang[state.lang]) || {};
  if (table[key]) return table[key];
  if (String(key).startsWith("custom-")) {
    const stored = customLibrary.find((item) => `custom-${item.id}` === key);
    if (stored) return stored.name;
    const placed = state.doc && state.doc.shapes.find((shape) => shape.type === key && shape.symbol);
    if (placed && placed.symbol.name) return placed.symbol.name;
  }
  if (String(key).startsWith("group:")) {
    const id = key.slice(6);
    if (id === "custom") return ui("custom-symbols");
    if (id === "arei") return "AREI";
    const categories = window.MisioArei.categories.concat(
      window.MisioNetwork.categories,
      window.MisioVehicle.categories,
      window.MisioAir.categories,
      window.MisioWater.categories,
    );
    const category = categories.find((item) => item.id === id);
    return category ? category.name : id;
  }
  const master = MASTERS.find((item) => item.type === key);
  if (master) return master.name;
  return key;
}

function ui(key, vars) {
  const tables = window.MisioUi || {};
  const table = tables[state.lang] || {};
  const english = tables.en || {};
  let text = table[key] || english[key] || key;
  if (!vars) return text;
  for (const [name, value] of Object.entries(vars)) {
    text = text.split("{" + name + "}").join(String(value));
  }
  return text;
}

function snap(value) {
  return Math.round(value / GRID) * GRID;
}

function maybeSnap(value) {
  return state.snap ? snap(value) : value;
}

function cloneDoc(doc) {
  return {
    shapes: doc.shapes.map(shapeRecord),
    connectors: doc.connectors.map(connectorRecord),
  };
}

function shapeRecord(shape) {
  const record = {
    id: String(shape.id),
    type: shape.type,
    x: shape.x,
    y: shape.y,
    w: shape.w,
    h: shape.h,
    text: String(shape.text ?? ""),
  };
  if (shape.type === "lane") {
    record.axis = laneAxis(shape);
    const color = laneHex(shape.color);
    if (color) record.color = color;
  }
  if (shape.symbol) {
    const symbol = sanitizeSymbol(shape.symbol);
    if (symbol) record.symbol = symbol;
  }
  if (shapeAngle(shape)) record.rotation = shapeAngle(shape);
  if (shape.type !== "lane") {
    const fill = laneHex(shape.fill);
    const line = laneHex(shape.line);
    const ink = laneHex(shape.ink);
    if (fill) record.fill = fill;
    if (line) record.line = line;
    if (ink) record.ink = ink;
    if (shape.noFill) record.noFill = true;
    if (shape.noLine) record.noLine = true;
    if (shape.dashed) record.dashed = true;
    const weight = Number(shape.weight);
    if (Number.isFinite(weight) && weight >= 0.75 && weight <= 8 && Math.abs(weight - 1.5) > 0.2) {
      record.weight = Math.round(weight * 10) / 10;
    }
    if (shape.valign === "top" || shape.valign === "bottom") record.valign = shape.valign;
    if (shape.halign === "left" || shape.halign === "right") record.halign = shape.halign;
    if (Number(shape.fontSize) >= 8) record.fontSize = Math.round(Number(shape.fontSize));
    if (Number(shape.radius) > 0) record.radius = Math.round(Number(shape.radius));
    if (shape.flipX) record.flipX = true;
    if (shape.flipY) record.flipY = true;
    if (shape.type === "decision" && shape.noSide === "left") record.noSide = "left";
    const image = shapeImage(shape.image);
    if (image) record.image = image;
  }
  return record;
}

function connectorRecord(connector) {
  const record = {
    id: String(connector.id),
    fromId: String(connector.fromId),
    fromPort: connector.fromPort,
    toId: String(connector.toId),
    toPort: connector.toPort,
    text: String(connector.text ?? ""),
  };
  if (knownEnds(connector.ends)) record.ends = connector.ends;
  const color = laneHex(connector.color);
  if (color && color !== CONNECTOR_INK) record.color = color;
  const ink = laneHex(connector.ink);
  if (ink && ink !== CONNECTOR_INK) record.ink = ink;
  if (connector.dashed) record.dashed = true;
  const weight = Number(connector.weight);
  if (Number.isFinite(weight) && weight >= 0.75 && weight <= 8 && Math.abs(weight - 1.5) > 0.2) {
    record.weight = Math.round(weight * 10) / 10;
  }
  const elbows = sanitizeElbows(connector.elbows);
  if (elbows.length) record.elbows = elbows;
  else {
    const bend = sanitizeBend(connector.bend);
    if (bend) record.bend = bend;
  }
  return record;
}

function sanitizeBackground(raw) {
  if (!raw || typeof raw !== "object") return null;
  const href = String(raw.href || "");
  if (!/^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(href) || href.length > 1200000) return null;
  const x = Number(raw.x);
  const y = Number(raw.y);
  const w = Number(raw.w);
  const h = Number(raw.h);
  if (![x, y, w, h].every(Number.isFinite)) return null;
  if (w < 20 || h < 20 || w > 8000 || h > 8000) return null;
  const background = { href, x, y, w, h };
  if (shapeAngle(raw)) background.rotation = shapeAngle(raw);
  if (raw.front) background.front = true;
  return background;
}

function shapeImage(value) {
  const href = String(value || "");
  if (!/^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(href) || href.length > 1200000) return "";
  return href;
}

function copyPicture(shape, raw) {
  if (!shape || !raw || shape.type === "lane") return;
  if (raw.flipX) shape.flipX = true;
  if (raw.flipY) shape.flipY = true;
  const image = shapeImage(raw.image);
  if (image) shape.image = image;
}

function labelChip(ink) {
  const { r, g, b } = hexChannels(ink || CONNECTOR_INK);
  const luminance = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
  return luminance > 0.72 ? "#1c1915" : "#fffcf7";
}

function pageTitle(name, n) {
  const text = String(name || "").trim().slice(0, 80);
  return text || ui("page-name", { n: n || 1 });
}

function blankPage(n) {
  return { name: ui("page-name", { n: n || 1 }), shapes: [], connectors: [], background: null };
}

function pagePayload(page) {
  const payload = {
    name: pageTitle(page.name, 1),
    shapes: (page.shapes || []).map(shapeRecord),
    connectors: (page.connectors || []).map(connectorRecord),
  };
  const background = sanitizeBackground(page.background);
  if (background) payload.background = background;
  return payload;
}

function serialize() {
  if (state.pages[state.page] !== state.doc) state.pages[state.page] = state.doc;
  const pages = (state.pages.length ? state.pages : [state.doc]).map(pagePayload);
  const active = pages[state.page] || pages[0];
  const payload = {
    app: "Misio",
    title: "Misio",
    version: pages.length > 1 ? 2 : 1,
    page: state.page,
    pages,
    shapes: active.shapes,
    connectors: active.connectors,
  };
  if (active.background) payload.background = active.background;
  return JSON.stringify(payload, null, 2);
}

function getShape(id) {
  return state.doc.shapes.find((shape) => shape.id === id) || null;
}

function getConnector(id) {
  return state.doc.connectors.find((connector) => connector.id === id) || null;
}

function selectedShapeIds() {
  if (!state.selection || state.selection.kind !== "shape") return [];
  const ids = Array.isArray(state.selection.ids) && state.selection.ids.length
    ? state.selection.ids
    : (state.selection.id ? [state.selection.id] : []);
  const unique = [];
  for (const id of ids) {
    if (getShape(id) && !unique.includes(id)) unique.push(id);
  }
  return unique;
}

function selectShapes(ids) {
  const unique = [];
  for (const id of ids) {
    if (getShape(id) && !unique.includes(id)) unique.push(id);
  }
  state.selection = unique.length
    ? { kind: "shape", id: unique[unique.length - 1], ids: unique }
    : null;
}

function shapeIsSelected(shape) {
  if (!state.selection || state.selection.kind !== "shape") return false;
  if (Array.isArray(state.selection.ids) && state.selection.ids.length) return state.selection.ids.includes(shape.id);
  return state.selection.id === shape.id;
}

function bumpId(id) {
  const number = Number(String(id).replace(/\D/g, ""));
  if (Number.isFinite(number)) state.nextId = Math.max(state.nextId, number + 1);
}

function uid() {
  return String(state.nextId++);
}

function setStatus(message) {
  statusEl.textContent = message;
  window.clearTimeout(statusTimer);
  if (message) statusTimer = window.setTimeout(() => { statusEl.textContent = ""; }, 4000);
}

function commitChange(before) {
  const now = serialize();
  if (now === before) return false;
  state.past.push(before);
  if (state.past.length > 100) state.past.shift();
  state.future = [];
  persistDraft();
  return true;
}

function pageFromRecords(raw, index) {
  return {
    name: pageTitle(raw && raw.name, index || 1),
    shapes: ((raw && raw.shapes) || []).map(shapeRecord),
    connectors: ((raw && raw.connectors) || []).map(connectorRecord),
    background: sanitizeBackground(raw && raw.background),
  };
}

function installPages(pages, index) {
  state.pages = pages.length ? pages : [blankPage(1)];
  const next = Number.isInteger(index) ? index : 0;
  state.page = Math.max(0, Math.min(next, state.pages.length - 1));
  state.doc = state.pages[state.page];
  state.selection = null;
  state.renamingPage = -1;
}

function applySnapshot(snapshot) {
  const data = JSON.parse(snapshot);
  const selection = state.selection;
  const pages = Array.isArray(data.pages) && data.pages.length
    ? data.pages.map((page, index) => pageFromRecords(page, index + 1))
    : [pageFromRecords(data, 1)];
  installPages(pages, Number.isInteger(data.page) ? data.page : 0);
  state.selection = selection;
  if (!state.selection) return;
  if (state.selection.kind === "background") {
    if (!state.doc.background) state.selection = null;
    return;
  }
  if (state.selection.kind === "shape") {
    const ids = selectedShapeIds();
    if (!ids.length) state.selection = null;
    else selectShapes(ids);
    return;
  }
  if (!getConnector(state.selection.id)) state.selection = null;
}

function undo() {
  if (!state.past.length) return;
  closeEditor(false);
  state.future.push(serialize());
  applySnapshot(state.past.pop());
  render();
}

function redo() {
  if (!state.future.length) return;
  closeEditor(false);
  state.past.push(serialize());
  applySnapshot(state.future.pop());
  render();
}

function symbolPacks() {
  return [window.MisioAir, window.MisioNetwork, window.MisioVehicle, window.MisioWater, window.MisioArei].filter(Boolean);
}

function symbolPorts(shape) {
  for (const pack of symbolPacks()) {
    const table = pack.ports;
    if (table && table[shape.type]) return { pack, ports: table[shape.type] };
  }
  return null;
}

function shapePorts(shape) {
  const symbol = customSymbol(shape);
  if (symbol) return symbol.ports.map((item) => item.id);
  const found = symbolPorts(shape);
  return found ? found.ports.map((item) => item.id) : PORTS;
}

function knownPort(port) {
  return typeof port === "string" && (Object.prototype.hasOwnProperty.call(PORT_VECTOR, port) || /^n\d+$/.test(port));
}

function mapIconPoint(pack, shape, nx, ny) {
  if (pack.iconPoint) return pack.iconPoint(shape, nx, ny);
  const box = pack.iconBox(shape);
  const size = Math.min(box.w, box.h);
  const ox = box.x + (box.w - size) / 2;
  const oy = box.y + (box.h - size) / 2;
  return { x: ox + (nx / 40) * size, y: oy + (ny / 40) * size };
}

function iconFrame(pack, shape) {
  const box = pack.iconBox(shape);
  const size = Math.min(box.w, box.h);
  return {
    x: box.x + (box.w - size) / 2,
    y: box.y + (box.h - size) / 2,
    size,
  };
}

function sideOnIcon(pack, shape, port) {
  if (!pack || !pack.iconBox) return null;
  if (port !== "top" && port !== "right" && port !== "bottom" && port !== "left") return null;
  const frame = iconFrame(pack, shape);
  const mid = frame.size / 2;
  if (port === "top") return { x: frame.x + mid, y: frame.y };
  if (port === "right") return { x: frame.x + frame.size, y: frame.y + mid };
  if (port === "bottom") return { x: frame.x + mid, y: frame.y + frame.size };
  return { x: frame.x, y: frame.y + mid };
}

function shapeAngle(shape) {
  const turn = Number(shape && shape.rotation);
  return turn === 90 || turn === 180 || turn === 270 ? turn : 0;
}

function shapeCenter(shape) {
  return { x: shape.x + shape.w / 2, y: shape.y + shape.h / 2 };
}

function contentShape(shape) {
  const angle = shapeAngle(shape);
  const quarter = angle === 90 || angle === 270;
  const w = quarter ? shape.h : shape.w;
  const h = quarter ? shape.w : shape.h;
  const center = shapeCenter(shape);
  return {
    ...shape,
    x: center.x - w / 2,
    y: center.y - h / 2,
    w,
    h,
    rotation: 0,
    turn: angle,
  };
}

function turnPoint(point, center, angle) {
  if (!angle) return point;
  const rad = angle * Math.PI / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const dx = point.x - center.x;
  const dy = point.y - center.y;
  return {
    x: center.x + dx * cos - dy * sin,
    y: center.y + dx * sin + dy * cos,
  };
}

function turnVector(vector, angle) {
  if (!angle) return vector;
  const rad = angle * Math.PI / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const [dx, dy] = vector;
  return [dx * cos - dy * sin, dx * sin + dy * cos];
}

function outlinePort(shape, port) {
  const { x, y, w, h, type } = shape;
  const right = x + w;
  const bottom = y + h;
  const cx = x + w / 2;
  const cy = y + h / 2;
  if (type === "data") {
    const slant = Math.min(28, w * 0.18);
    if (port === "left") return { x: x + slant / 2, y: cy };
    if (port === "right") return { x: right - slant / 2, y: cy };
  }
  if (type === "manual") {
    const slant = Math.min(22, h * 0.28);
    if (port === "top") return { x: cx, y: y + slant / 2 };
  }
  if (type === "document") {
    const wave = Math.min(16, h * 0.18);
    if (port === "bottom") return { x: cx, y: bottom - wave * 0.3 };
  }
  if (type === "bus") {
    if (port === "left") return { x, y: cy };
    if (port === "right") return { x: right, y: cy };
    if (port === "top" || port === "bottom") return { x: cx, y: cy };
  }
  return null;
}

function localPortPoint(shape, port) {
  const symbol = customSymbol(shape);
  if (symbol) {
    const item = symbol.ports.find((entry) => entry.id === port);
    if (item) return customIconPoint(shape, item.x, item.y);
  }
  const onOutline = outlinePort(shape, port);
  if (onOutline) return onOutline;
  const found = symbolPorts(shape);
  if (found) {
    const item = found.ports.find((entry) => entry.id === port);
    if (item) {
      if (item.edge) return { x: shape.x + item.x * shape.w, y: shape.y + item.y * shape.h };
      return mapIconPoint(found.pack, shape, item.x, item.y);
    }
  }
  const pack = symbolPack(shape.type);
  const onIcon = sideOnIcon(pack, shape, port);
  if (onIcon) return onIcon;
  switch (port) {
    case "top": return { x: shape.x + shape.w / 2, y: shape.y };
    case "right": return { x: shape.x + shape.w, y: shape.y + shape.h / 2 };
    case "bottom": return { x: shape.x + shape.w / 2, y: shape.y + shape.h };
    default: return { x: shape.x, y: shape.y + shape.h / 2 };
  }
}

function flipPoint(point, center, shape) {
  return {
    x: shape && shape.flipX ? center.x * 2 - point.x : point.x,
    y: shape && shape.flipY ? center.y * 2 - point.y : point.y,
  };
}

function flipVector(vector, shape) {
  return [
    shape && shape.flipX ? -vector[0] : vector[0],
    shape && shape.flipY ? -vector[1] : vector[1],
  ];
}

function flipTransform(shape) {
  if (!shape || (!shape.flipX && !shape.flipY)) return "";
  const center = shapeCenter(shape);
  const sx = shape.flipX ? -1 : 1;
  const sy = shape.flipY ? -1 : 1;
  return `translate(${center.x} ${center.y}) scale(${sx} ${sy}) translate(${-center.x} ${-center.y})`;
}

function portPoint(shape, port) {
  const local = contentShape(shape);
  const center = shapeCenter(shape);
  return turnPoint(flipPoint(localPortPoint(local, port), center, shape), center, local.turn);
}

function portVectorOf(shape, port) {
  const symbol = shape && customSymbol(shape);
  if (symbol) {
    const item = symbol.ports.find((entry) => entry.id === port);
    const base = item && PORT_VECTOR[item.dir] ? PORT_VECTOR[item.dir] : PORT_VECTOR.bottom;
    return turnVector(flipVector(base, shape), shapeAngle(shape));
  }
  const found = shape && symbolPorts(shape);
  const item = found && found.ports.find((entry) => entry.id === port);
  const base = item && PORT_VECTOR[item.dir] ? PORT_VECTOR[item.dir] : (PORT_VECTOR[port] || PORT_VECTOR.bottom);
  return turnVector(flipVector(base, shape), shapeAngle(shape));
}

function dedupe(points) {
  const result = [];
  for (const point of points) {
    const last = result[result.length - 1];
    if (!last || Math.hypot(last.x - point.x, last.y - point.y) > 0.5) result.push(point);
  }
  return result;
}

function routePoints(start, startVec, end, endVec) {
  const [sdx, sdy] = startVec;
  const [edx, edy] = endVec;
  const p1 = { x: start.x + sdx * STUB, y: start.y + sdy * STUB };
  const p2 = { x: end.x + edx * STUB, y: end.y + edy * STUB };
  const points = [start, p1];
  if (Math.abs(p1.x - p2.x) < 0.5 || Math.abs(p1.y - p2.y) < 0.5) {
    points.push(p2);
  } else if (sdx !== 0 && edx !== 0) {
    const midX = (p1.x + p2.x) / 2;
    points.push({ x: midX, y: p1.y }, { x: midX, y: p2.y }, p2);
  } else if (sdy !== 0 && edy !== 0) {
    if (Math.abs(start.x - end.x) <= GRID / 2) points.push(p2);
    else {
      const midY = (p1.y + p2.y) / 2;
      points.push({ x: p1.x, y: midY }, { x: p2.x, y: midY }, p2);
    }
  } else if (sdx !== 0) {
    points.push({ x: p2.x, y: p1.y }, p2);
  } else {
    points.push({ x: p1.x, y: p2.y }, p2);
  }
  points.push(end);
  return dedupe(points);
}

function sanitizeBend(raw) {
  if (!raw || typeof raw !== "object") return null;
  if (raw.axis === "h") {
    const y = Number(raw.y);
    if (!Number.isFinite(y)) return null;
    return { axis: "h", y };
  }
  if (raw.axis === "v") {
    const x = Number(raw.x);
    if (!Number.isFinite(x)) return null;
    return { axis: "v", x };
  }
  return null;
}

function bendOf(connector) {
  return connector ? sanitizeBend(connector.bend) : null;
}

function routeBent(start, startVec, end, endVec, bend) {
  const [sdx, sdy] = startVec;
  const [edx, edy] = endVec;
  const p1 = { x: start.x + sdx * STUB, y: start.y + sdy * STUB };
  const p2 = { x: end.x + edx * STUB, y: end.y + edy * STUB };
  if (bend.axis === "v") {
    const x = bend.x;
    return dedupe([start, p1, { x, y: p1.y }, { x, y: p2.y }, p2, end]);
  }
  const y = bend.y;
  return dedupe([start, p1, { x: p1.x, y }, { x: p2.x, y }, p2, end]);
}

function sanitizeElbows(raw) {
  if (!Array.isArray(raw)) return [];
  const points = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const x = Number(item.x);
    const y = Number(item.y);
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    const point = { x, y };
    const last = points[points.length - 1];
    if (last && Math.hypot(last.x - point.x, last.y - point.y) <= 0.5) continue;
    points.push(point);
    if (points.length >= 48) break;
  }
  return points;
}

function elbowsOf(connector) {
  return connector ? sanitizeElbows(connector.elbows) : [];
}

function cleanupRoute(points) {
  const deduped = dedupe(points);
  const result = [];
  for (const point of deduped) {
    const prev = result[result.length - 1];
    if (prev && Math.hypot(prev.x - point.x, prev.y - point.y) <= 0.5) continue;
    const before = result[result.length - 2];
    if (prev && before) {
      const sameX = Math.abs(before.x - prev.x) < 0.5 && Math.abs(prev.x - point.x) < 0.5;
      const sameY = Math.abs(before.y - prev.y) < 0.5 && Math.abs(prev.y - point.y) < 0.5;
      if (sameX || sameY) {
        result[result.length - 1] = { x: point.x, y: point.y };
        const earlier = result[result.length - 2];
        if (earlier && Math.hypot(earlier.x - point.x, earlier.y - point.y) <= 0.5) result.pop();
        continue;
      }
    }
    result.push({ x: point.x, y: point.y });
  }
  return result;
}

function makeOrthogonal(points) {
  if (!points.length) return [];
  const out = [{ x: points[0].x, y: points[0].y }];
  for (let index = 1; index < points.length; index += 1) {
    const prev = out[out.length - 1];
    const next = points[index];
    if (Math.abs(prev.x - next.x) < 0.5 || Math.abs(prev.y - next.y) < 0.5) {
      out.push({ x: next.x, y: next.y });
      continue;
    }
    const before = out.length >= 2 ? out[out.length - 2] : null;
    const goingHoriz = before
      ? Math.abs(before.y - prev.y) <= Math.abs(before.x - prev.x)
      : Math.abs(next.x - prev.x) >= Math.abs(next.y - prev.y);
    if (goingHoriz) out.push({ x: next.x, y: prev.y });
    else out.push({ x: prev.x, y: next.y });
    out.push({ x: next.x, y: next.y });
  }
  return cleanupRoute(out);
}

function axisAligned(a, b) {
  return Math.abs(a.x - b.x) <= 1.5 || Math.abs(a.y - b.y) <= 1.5;
}

function routeElbows(start, startVec, end, endVec, elbows) {
  const [sdx, sdy] = startVec;
  const [edx, edy] = endVec;
  const stubStart = { x: start.x + sdx * STUB, y: start.y + sdy * STUB };
  const stubEnd = { x: end.x + edx * STUB, y: end.y + edy * STUB };
  const mids = elbows.map((point) => ({ x: point.x, y: point.y }));
  const points = [{ x: start.x, y: start.y }];
  if (!axisAligned(start, mids[0])) points.push(stubStart);
  points.push(...mids);
  if (!axisAligned(end, mids[mids.length - 1])) points.push(stubEnd);
  points.push({ x: end.x, y: end.y });
  return makeOrthogonal(points);
}

function connectorPoints(connector) {
  const from = getShape(connector.fromId);
  const to = getShape(connector.toId);
  if (!from || !to) return null;
  const start = portPoint(from, connector.fromPort);
  const startVec = portVectorOf(from, connector.fromPort);
  const end = portPoint(to, connector.toPort);
  const endVec = portVectorOf(to, connector.toPort);
  const elbows = elbowsOf(connector);
  if (elbows.length) return routeElbows(start, startVec, end, endVec, elbows);
  const bend = bendOf(connector);
  const route = bend ? routeBent : routePoints;
  return cleanupRoute(route(start, startVec, end, endVec, bend));
}

function previewPoints(shape, port, cursor) {
  const start = portPoint(shape, port);
  const [dx, dy] = portVectorOf(shape, port);
  const p1 = { x: start.x + dx * STUB, y: start.y + dy * STUB };
  const points = [start, p1];
  if (dx !== 0) points.push({ x: cursor.x, y: p1.y }, cursor);
  else points.push({ x: p1.x, y: cursor.y }, cursor);
  return dedupe(points);
}

function toPath(points) {
  return points.map((point, index) => `${index === 0 ? "M" : "L"}${point.x.toFixed(1)} ${point.y.toFixed(1)}`).join(" ");
}

function midpoint(points) {
  let total = 0;
  const lengths = [];
  for (let index = 1; index < points.length; index += 1) {
    const length = Math.hypot(points[index].x - points[index - 1].x, points[index].y - points[index - 1].y);
    lengths.push(length);
    total += length;
  }
  let remain = total / 2;
  for (let index = 1; index < points.length; index += 1) {
    if (lengths[index - 1] >= remain) {
      const t = lengths[index - 1] === 0 ? 0 : remain / lengths[index - 1];
      return {
        x: points[index - 1].x + (points[index].x - points[index - 1].x) * t,
        y: points[index - 1].y + (points[index].y - points[index - 1].y) * t,
      };
    }
    remain -= lengths[index - 1];
  }
  return points[0];
}

function textWidth(text, size) {
  measureCtx.font = `${size}px Segoe UI, Helvetica Neue, sans-serif`;
  return measureCtx.measureText(text).width;
}

function wrapLines(text, maxWidth, fontSize) {
  const lines = [];
  for (const paragraph of String(text).split("\n")) {
    let line = "";
    for (const word of paragraph.split(/\s+/)) {
      if (!word) continue;
      const trial = line ? `${line} ${word}` : word;
      if (textWidth(trial, fontSize) <= maxWidth) {
        line = trial;
        continue;
      }
      if (line) lines.push(line);
      if (textWidth(word, fontSize) <= maxWidth) {
        line = word;
        continue;
      }
      let chunk = "";
      for (const character of word) {
        if (textWidth(chunk + character, fontSize) <= maxWidth) chunk += character;
        else {
          if (chunk) lines.push(chunk);
          chunk = character;
        }
      }
      line = chunk;
    }
    if (line) lines.push(line);
  }
  return lines.length ? lines : [""];
}

function labelMaxWidth(shape) {
  if (shape.type === "decision") return shape.w * 0.42;
  if (shape.type === "preparation" || shape.type === "data" || shape.type === "delay") return shape.w * 0.58;
  if (shape.type === "terminator" || shape.type === "offpage" || shape.type === "onpage") return shape.w * 0.62;
  if (shape.type === "text") return Math.max(24, shape.w - 12);
  return Math.max(24, shape.w - 20);
}

function labelLayout(shape) {
  const maxWidth = labelMaxWidth(shape);
  const preferred = Number(shape.fontSize);
  let size = Number.isFinite(preferred) && preferred >= 8 ? Math.min(preferred, 64) : 15;
  let lines = wrapLines(shape.text, maxWidth, size);
  const floor = Number.isFinite(preferred) && preferred > 15 ? 13 : 11;
  while (size > floor && lines.length * size * 1.25 > shape.h - 16) {
    size -= 1;
    lines = wrapLines(shape.text, maxWidth, size);
  }
  return { lines, size, maxWidth };
}

function symbolPack(type) {
  const id = String(type);
  if (id.startsWith("arei-")) return window.MisioArei;
  if (id.startsWith("net-")) return window.MisioNetwork;
  if (id.startsWith("veh-")) return window.MisioVehicle;
  if (id.startsWith("air-")) return window.MisioAir;
  if (id.startsWith("h2o-")) return window.MisioWater;
  return null;
}

function drawAreiLabel(parent, shape) {
  const text = String(shape.text || "").trim();
  if (!text) return;
  const pack = symbolPack(shape.type);
  const caption = pack.captionBox && pack.captionBox(shape);
  const icon = caption ? null : pack.iconBox(shape);
  const maxWidth = caption ? caption.w : Math.max(24, shape.w - 8);
  let size = caption ? 13 : 12;
  let lines = wrapLines(text, maxWidth, size).slice(0, caption ? 2 : 3);
  while (caption && size > 10 && lines.length * size * 1.2 > caption.h) {
    size -= 1;
    lines = wrapLines(text, maxWidth, size).slice(0, 2);
  }
  const lineHeight = size * (caption ? 1.2 : 1.25);
  const cx = caption ? caption.x + caption.w / 2 : shape.x + shape.w / 2;
  const anchorY = caption
    ? caption.y + caption.h / 2
    : icon.y + icon.h + size + 2;
  const node = el("text", {
    x: cx,
    y: caption ? anchorY - ((lines.length - 1) * lineHeight) / 2 : anchorY,
    "text-anchor": "middle",
    "dominant-baseline": caption ? "middle" : null,
    "font-family": "Segoe UI, Helvetica Neue, sans-serif",
    "font-size": size,
    fill: labelInk(shape),
  }, parent);
  lines.forEach((line, index) => {
    const tspan = el("tspan", { x: cx, dy: index === 0 ? 0 : lineHeight }, node);
    tspan.textContent = line;
  });
  const spinY = caption ? anchorY : anchorY + ((lines.length - 1) * lineHeight) / 2;
  keepTextUpright(node, cx, spinY, shape.turn);
}

function drawLabel(parent, shape) {
  if (shape.type === "legend") return;
  if (customSymbol(shape)) {
    drawCustomLabel(parent, shape);
    return;
  }
  if (symbolPack(shape.type)) {
    drawAreiLabel(parent, shape);
    return;
  }
  if (!String(shape.text).trim()) return;
  const { lines, size } = labelLayout(shape);
  const lineHeight = size * 1.25;
  const valign = shape.valign === "top" || shape.valign === "bottom" ? shape.valign : "middle";
  const halign = shape.halign === "left" || shape.halign === "right" ? shape.halign : "center";
  const pad = Math.max(8, Math.round(size * 0.4));
  let x = shape.x + shape.w / 2;
  let anchor = "middle";
  if (halign === "left") {
    x = shape.x + pad;
    anchor = "start";
  } else if (halign === "right") {
    x = shape.x + shape.w - pad;
    anchor = "end";
  }
  const block = (lines.length - 1) * lineHeight;
  let y = shape.y + shape.h / 2 - block / 2;
  let baseline = "middle";
  if (valign === "top") {
    y = shape.y + pad;
    baseline = "hanging";
  } else if (valign === "bottom") {
    y = shape.y + shape.h - pad - block;
    baseline = "hanging";
  }
  const text = el("text", {
    x,
    y,
    "text-anchor": anchor,
    "dominant-baseline": baseline,
    "font-family": "Segoe UI, Helvetica Neue, sans-serif",
    "font-size": size,
    fill: labelInk(shape),
  }, parent);
  lines.forEach((line, index) => {
    const tspan = el("tspan", { x, dy: index === 0 ? 0 : lineHeight }, text);
    tspan.textContent = line;
  });
  keepTextUpright(text, shape.x + shape.w / 2, shape.y + shape.h / 2, shape.turn);
}

let plainDraw = false;

function shapePaint(shape) {
  const selected = !plainDraw && shapeIsSelected(shape);
  const fill = laneHex(shape.fill);
  const line = laneHex(shape.line);
  const keepsLine = shape.type !== "lane" && shape.type !== "legend" && shape.type !== "bus";
  let stroke = shape.noLine ? "none" : (line || "#1c1915");
  if (selected && (!keepsLine || shape.noLine)) stroke = "#184e86";
  const weight = shape.noLine ? 1.5 : shapeStroke(shape);
  return {
    fill: shape.noFill ? "none" : (fill || "#fffcf7"),
    stroke,
    sw: selected ? weight + 0.75 : weight,
    dash: shape.dashed ? "5 4" : "",
    selected,
  };
}

function assignWeight(target, wanted) {
  const weight = Number(wanted);
  if (!Number.isFinite(weight) || Math.abs(weight - 1.5) < 0.05) {
    if (!target.weight) return false;
    delete target.weight;
    return true;
  }
  const stored = Math.round(Math.min(8, Math.max(0.75, weight)) * 10) / 10;
  if (target.weight === stored) return false;
  target.weight = stored;
  return true;
}

function copyWeight(target, raw) {
  const weight = Number(raw && raw.weight);
  if (Number.isFinite(weight) && weight >= 0.75 && weight <= 8 && Math.abs(weight - 1.5) > 0.2) {
    target.weight = Math.round(weight * 10) / 10;
  }
}

function shapeStroke(shape) {
  const weight = Number(shape && shape.weight);
  if (!Number.isFinite(weight)) return 1.5;
  return Math.min(8, Math.max(0.75, weight));
}

function storedWeight(shape) {
  const weight = shapeStroke(shape);
  if (weight <= 1.2) return 1;
  if (weight >= 2.2) return 3;
  return 1.5;
}

function markStrokeButtons(weight, dashed, uniform) {
  for (const step of document.querySelectorAll(".stroke-step")) {
    const wanted = Number(step.dataset.weight);
    step.setAttribute("aria-pressed", uniform && Math.abs(wanted - weight) < 0.05 ? "true" : "false");
  }
  for (const dashButton of document.querySelectorAll(".stroke-dash")) {
    dashButton.setAttribute("aria-pressed", dashed ? "true" : "false");
  }
}

function labelInk(shape) {
  const ink = laneHex(shape.ink);
  if (ink) return ink;
  const fill = laneHex(shape.fill);
  if (fill) return laneInk(fill);
  return "#1c1915";
}

function masterByType(type) {
  return MASTERS.find((item) => item.type === type) || customMasters().find((item) => item.type === type) || null;
}

function usedLegendMasters(shapes) {
  const seen = new Set();
  const masters = [];
  for (const shape of shapes) {
    if (shape.type === "legend" || seen.has(shape.type)) continue;
    const master = masterByType(shape.type)
      || (shape.symbol ? { type: shape.type, name: shape.symbol.name, symbol: shape.symbol } : null);
    if (master) {
      seen.add(shape.type);
      masters.push(master);
    }
  }
  return masters;
}

function legendLayout(masters) {
  const columns = masters.length > 12 ? 2 : 1;
  let nameWidth = textWidth(labelFor("legend"), 13);
  for (const master of masters) nameWidth = Math.max(nameWidth, textWidth(labelFor(master.type), 13));
  const columnWidth = LEGEND_ICON + LEGEND_GAP + nameWidth;
  const width = Math.ceil(LEGEND_PAD * 2 + columns * columnWidth + (columns - 1) * 18);
  const rows = Math.ceil(masters.length / columns) || 1;
  const height = Math.ceil(LEGEND_PAD + LEGEND_TITLE + rows * LEGEND_ROW + 6);
  return {
    w: Math.max(MIN_SIZE, width),
    h: Math.max(MIN_SIZE, height),
    columns,
    columnWidth,
    rows,
  };
}

function legendMasters(shape) {
  const wanted = String(shape.text || "").split("\n").map((type) => type.trim()).filter(Boolean);
  const masters = [];
  for (const type of wanted) {
    const master = masterByType(type);
    if (master) masters.push(master);
    else {
      const placed = state.doc.shapes.find((item) => item.type === type && item.symbol);
      if (placed) masters.push({ type, name: placed.symbol.name, symbol: placed.symbol });
    }
  }
  return masters;
}

function drawLegend(parent, shape, paint) {
  const { x, y, w, h } = shape;
  el("rect", {
    x, y, width: w, height: h, rx: 8,
    fill: "#fffcf7",
    stroke: paint.stroke,
    "stroke-width": paint.sw,
  }, parent);
  const title = el("text", {
    x: x + LEGEND_PAD,
    y: y + LEGEND_PAD + 13,
    fill: "#1c1915",
    "font-family": "Segoe UI, Helvetica Neue, sans-serif",
    "font-size": 13,
    "font-weight": 600,
  }, parent);
  title.textContent = labelFor("legend");
  el("line", {
    x1: x + LEGEND_PAD,
    y1: y + LEGEND_PAD + LEGEND_TITLE - 4,
    x2: x + w - LEGEND_PAD,
    y2: y + LEGEND_PAD + LEGEND_TITLE - 4,
    stroke: "#e2dcd2",
    "stroke-width": 1,
  }, parent);
  const masters = legendMasters(shape);
  const layout = legendLayout(masters);
  const iconPaint = { fill: "#fffcf7", stroke: "#1c1915", sw: 1.25, selected: false };
  masters.forEach((master, index) => {
    const column = Math.floor(index / layout.rows);
    const row = index % layout.rows;
    const ix = x + LEGEND_PAD + column * (layout.columnWidth + 18);
    const iy = y + LEGEND_PAD + LEGEND_TITLE + row * LEGEND_ROW + (LEGEND_ROW - LEGEND_ICON) / 2;
    drawOutline(parent, { type: master.type, symbol: master.symbol, x: ix, y: iy, w: LEGEND_ICON, h: LEGEND_ICON, text: "" }, iconPaint);
    const name = el("text", {
      x: ix + LEGEND_ICON + LEGEND_GAP,
      y: iy + LEGEND_ICON / 2,
      fill: "#1c1915",
      "font-family": "Segoe UI, Helvetica Neue, sans-serif",
      "font-size": 13,
      "dominant-baseline": "middle",
    }, parent);
    name.textContent = labelFor(master.type);
  });
}

function laneAxis(shape) {
  return shape && shape.axis === "column" ? "column" : "row";
}

function laneMin(shape) {
  return laneAxis(shape) === "column" ? { w: 160, h: 220 } : { w: 320, h: 140 };
}

function laneHead(shape) {
  return laneAxis(shape) === "column"
    ? Math.min(48, shape.h / 3)
    : Math.min(112, shape.w / 3);
}

const LANE_BODY = "#f4f7fb";
const LANE_HEAD = "#e6eef6";
const LANE_HEAD_SELECTED = "#d6e4f2";

function copyTextLayout(shape, raw) {
  if (!shape || !raw) return;
  if (raw.valign === "top" || raw.valign === "bottom") shape.valign = raw.valign;
  if (raw.halign === "left" || raw.halign === "right") shape.halign = raw.halign;
  const size = Number(raw.fontSize);
  if (Number.isFinite(size) && size >= 8 && size <= 96) shape.fontSize = Math.round(size);
  const radius = Number(raw.radius);
  if (Number.isFinite(radius) && radius > 0 && radius <= 240) shape.radius = Math.round(radius);
  if (raw.noSide === "left") shape.noSide = "left";
}

function noSideOf(shape) {
  return shape && shape.noSide === "left" ? "left" : "right";
}

function noCaptionPoint(shape, side) {
  const local = contentShape(shape);
  const point = {
    x: side === "left" ? local.x - 8 : local.x + local.w + 8,
    y: local.y + local.h / 2 - 8,
  };
  return turnPoint(point, shapeCenter(shape), local.turn);
}

function noSideAt(shape, point) {
  const center = shapeCenter(shape);
  const local = turnPoint(point, center, -shapeAngle(shape));
  return local.x < center.x ? "left" : "right";
}

function hitNoCaption(point) {
  if (!point) return null;
  let best = null;
  let bestDistance = Infinity;
  for (let index = state.doc.shapes.length - 1; index >= 0; index -= 1) {
    const shape = state.doc.shapes[index];
    if (shape.type !== "decision") continue;
    const side = noSideOf(shape);
    const anchor = noCaptionPoint(shape, side);
    const left = side === "left" ? anchor.x - 44 : anchor.x - 6;
    const right = side === "left" ? anchor.x + 6 : anchor.x + 44;
    const top = anchor.y - 18;
    const bottom = anchor.y + 10;
    if (point.x < left || point.x > right || point.y < top || point.y > bottom) continue;
    const distance = Math.hypot(point.x - anchor.x, point.y - anchor.y);
    if (distance < bestDistance) {
      best = shape;
      bestDistance = distance;
    }
  }
  return best;
}

function setDecisionNoSide(shape, side) {
  if (!shape || shape.type !== "decision") return false;
  const next = side === "left" ? "left" : "right";
  const previous = noSideOf(shape);
  if (previous === next) return false;
  if (next === "left") shape.noSide = "left";
  else delete shape.noSide;
  const leaving = state.doc.connectors.filter((connector) => connector.fromId === shape.id);
  const onPrevious = leaving.filter((connector) => connector.fromPort === previous);
  const onNext = leaving.filter((connector) => connector.fromPort === next);
  const moving = onPrevious.length && onNext.length ? leaving.filter((connector) => connector.fromPort === previous || connector.fromPort === next) : onPrevious;
  for (const connector of moving) {
    connector.fromPort = connector.fromPort === previous ? next : previous;
    delete connector.elbows;
    delete connector.bend;
  }
  return true;
}

function laneHex(value) {
  const text = String(value || "").trim().toLowerCase();
  const match = text.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/);
  if (!match) return "";
  const hex = match[1];
  if (hex.length === 3) return `#${hex[0]}${hex[0]}${hex[1]}${hex[1]}${hex[2]}${hex[2]}`;
  return `#${hex}`;
}

function hexChannels(hex) {
  const value = parseInt(hex.slice(1), 16);
  return { r: (value >> 16) & 255, g: (value >> 8) & 255, b: value & 255 };
}

function mixHex(hex, toward, amount) {
  const left = hexChannels(hex);
  const right = hexChannels(toward);
  const channel = (from, to) => Math.round(from + (to - from) * amount);
  const byte = (n) => n.toString(16).padStart(2, "0");
  return `#${byte(channel(left.r, right.r))}${byte(channel(left.g, right.g))}${byte(channel(left.b, right.b))}`;
}

function laneInk(hex) {
  const { r, g, b } = hexChannels(hex);
  const luminance = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
  return luminance < 0.45 ? "#fffcf7" : "#1c1915";
}

function laneFills(shape, selected) {
  const color = laneHex(shape.color);
  if (!color) return { body: LANE_BODY, head: selected ? LANE_HEAD_SELECTED : LANE_HEAD, ink: "#1c1915" };
  const head = selected ? mixHex(color, "#1c1915", 0.14) : color;
  return { body: mixHex(color, "#fffcf7", 0.62), head, ink: laneInk(head) };
}

function selectedLanes() {
  return selectedShapeIds().map(getShape).filter((shape) => shape && shape.type === "lane");
}

const SHAPE_PAPER = "#fffcf7";

function selectedColorShapes() {
  return selectedShapeIds()
    .map(getShape)
    .filter((shape) => shape && shape.type !== "lane" && shape.type !== "legend" && shape.type !== "bus");
}

function paintSelectedShapeFill(value) {
  const shapes = selectedColorShapes();
  if (!shapes.length) return false;
  const color = laneHex(value);
  const stored = color && color !== SHAPE_PAPER ? color : "";
  let changed = false;
  for (const shape of shapes) {
    if (stored) {
      if (shape.fill !== stored) {
        shape.fill = stored;
        changed = true;
      }
      if (shape.noFill) {
        shape.noFill = false;
        changed = true;
      }
      if (shape.type === "text" && shape.bare) {
        shape.bare = false;
        changed = true;
      }
    } else if (shape.fill) {
      delete shape.fill;
      changed = true;
    }
  }
  return changed;
}

const SHAPE_LINE = "#1c1915";

function paintSelectedShapeLine(value) {
  const shapes = selectedColorShapes();
  if (!shapes.length) return false;
  const color = laneHex(value);
  const stored = color && color !== SHAPE_LINE ? color : "";
  let changed = false;
  for (const shape of shapes) {
    if (stored) {
      if (shape.line !== stored) {
        shape.line = stored;
        changed = true;
      }
    } else if (shape.line) {
      delete shape.line;
      changed = true;
    }
    if (shape.noLine) {
      delete shape.noLine;
      changed = true;
    }
  }
  return changed;
}

function paintSelectedShapeWeight(value) {
  const shapes = selectedColorShapes();
  if (!shapes.length) return false;
  let changed = false;
  for (const shape of shapes) changed = assignWeight(shape, value) || changed;
  return changed;
}

function paintSelectedLineWeight(value) {
  if (selectedColorShapes().length) return paintSelectedShapeWeight(value);
  const connector = selectedConnector();
  if (!connector) return false;
  return assignWeight(connector, value);
}

function toggleSelectedLineDash() {
  const shapes = selectedColorShapes();
  if (shapes.length) return toggleSelectedShapeDash();
  const connector = selectedConnector();
  if (!connector) return false;
  const enable = !connector.dashed;
  assignFlag(connector, "dashed", enable);
  return enable;
}

function toggleSelectedShapeDash() {
  const shapes = selectedColorShapes();
  if (!shapes.length) return false;
  const enable = !shapes.every((shape) => shape.dashed);
  let changed = false;
  for (const shape of shapes) changed = assignFlag(shape, "dashed", enable) || changed;
  return enable;
}

function paintSelectedShapeInk(value) {
  const shapes = selectedColorShapes();
  if (!shapes.length) return false;
  const color = laneHex(value);
  let changed = false;
  for (const shape of shapes) {
    if (color) {
      if (shape.ink !== color) {
        shape.ink = color;
        changed = true;
      }
    } else if (shape.ink) {
      delete shape.ink;
      changed = true;
    }
  }
  return changed;
}

function paintSelectedLanes(value) {
  const lanes = selectedLanes();
  if (!lanes.length) return false;
  const color = laneHex(value);
  const stored = color && color !== LANE_HEAD ? color : "";
  let changed = false;
  for (const lane of lanes) {
    if (stored) {
      if (lane.color !== stored) {
        lane.color = stored;
        changed = true;
      }
    } else if (lane.color) {
      delete lane.color;
      changed = true;
    }
  }
  return changed;
}

function shapesInsideLane(lane) {
  return state.doc.shapes.filter((shape) => {
    if (shape.id === lane.id || shape.type === "lane" || shape.type === "legend") return false;
    const cx = shape.x + shape.w / 2;
    const cy = shape.y + shape.h / 2;
    return cx >= lane.x && cx <= lane.x + lane.w && cy >= lane.y && cy <= lane.y + lane.h;
  });
}

function drawLane(parent, shape, paint) {
  const head = laneHead(shape);
  const column = laneAxis(shape) === "column";
  const fills = laneFills(shape, paint.selected);
  el("rect", {
    x: shape.x,
    y: shape.y,
    width: shape.w,
    height: shape.h,
    fill: fills.body,
    stroke: paint.stroke,
    "stroke-width": paint.sw,
  }, parent);
  el("rect", {
    x: shape.x,
    y: shape.y,
    width: column ? shape.w : head,
    height: column ? head : shape.h,
    fill: fills.head,
    stroke: paint.stroke,
    "stroke-width": paint.sw,
  }, parent);
  const maxWidth = Math.max(24, (column ? shape.w : head) - 16);
  const lines = wrapLines(shape.text || ui("lane"), maxWidth, 14).slice(0, 4);
  const lineHeight = 18;
  const cx = column ? shape.x + shape.w / 2 : shape.x + head / 2;
  const cy = column ? shape.y + head / 2 : shape.y + shape.h / 2;
  const text = el("text", {
    x: cx,
    y: cy - ((lines.length - 1) * lineHeight) / 2,
    "text-anchor": "middle",
    "dominant-baseline": "middle",
    "font-family": "Segoe UI, Helvetica Neue, sans-serif",
    "font-size": 14,
    "font-weight": 600,
    fill: fills.ink,
  }, parent);
  lines.forEach((line, index) => {
    const tspan = el("tspan", { x: cx, dy: index === 0 ? 0 : lineHeight }, text);
    tspan.textContent = line;
  });
}

function isCustomType(type) {
  return /^custom-[0-9a-f]{16}$/.test(String(type || ""));
}

function symbolNumber(value, limit = 40) {
  const number = Number(value);
  if (!Number.isFinite(number) || number < 0 || number > limit) return null;
  return Math.round(number * 100) / 100;
}

function styledStroke(item, stroke) {
  if (!stroke) return null;
  if (Number(item.weight) === 2 && stroke.kind !== "text") stroke.weight = 2;
  const canFill = stroke.kind === "rect" || stroke.kind === "ellipse" || (stroke.kind === "polyline" && stroke.closed);
  if (item.fill === true && canFill) stroke.fill = true;
  return stroke;
}

function sanitizeStroke(item, limit = 40) {
  if (!item || typeof item !== "object") return null;
  if (item.kind === "line") {
    const coords = ["x1", "y1", "x2", "y2"].map((key) => symbolNumber(item[key], limit));
    if (coords.some((value) => value == null)) return null;
    const [x1, y1, x2, y2] = coords;
    if (Math.hypot(x2 - x1, y2 - y1) < 0.5) return null;
    return styledStroke(item, { kind: "line", x1, y1, x2, y2 });
  }
  if (item.kind === "polyline") {
    if (!Array.isArray(item.points) || item.points.length < 2 || item.points.length > 24) return null;
    const points = [];
    for (const point of item.points) {
      const x = point && symbolNumber(point.x, limit);
      const y = point && symbolNumber(point.y, limit);
      if (x == null || y == null) return null;
      points.push({ x, y });
    }
    let length = 0;
    for (let index = 1; index < points.length; index += 1) {
      length += Math.hypot(points[index].x - points[index - 1].x, points[index].y - points[index - 1].y);
    }
    if (length < 0.5) return null;
    const stroke = { kind: "polyline", points };
    if (item.closed === true && points.length >= 3) stroke.closed = true;
    return styledStroke(item, stroke);
  }
  if (item.kind === "text") {
    const x = symbolNumber(item.x, limit);
    const y = symbolNumber(item.y, limit);
    const text = String(item.text || "").trim().replace(/\s+/g, " ").slice(0, 40);
    const size = symbolNumber(item.size);
    if (x == null || y == null || !text) return null;
    return { kind: "text", x, y, text, size: Math.min(16, Math.max(4, size == null ? 7 : size)) };
  }
  if (item.kind !== "rect" && item.kind !== "ellipse") return null;
  const coords = ["x", "y", "w", "h"].map((key) => symbolNumber(item[key], limit));
  if (coords.some((value) => value == null)) return null;
  const [x, y, w, h] = coords;
  if (w < 1 || h < 1 || x + w > limit + 0.01 || y + h > limit + 0.01) return null;
  return styledStroke(item, { kind: item.kind, x, y, w, h });
}

function sanitizeSymbol(raw) {
  if (!raw || typeof raw !== "object") return null;
  const name = String(raw.name || "").trim().replace(/\s+/g, " ").slice(0, 80);
  if (!name || !Array.isArray(raw.strokes) || raw.strokes.length > 40) return null;
  if (!Array.isArray(raw.ports) || raw.ports.length > 16) return null;
  const extent = symbolExtentOf({ symbol: raw });
  const strokes = raw.strokes.map((item) => sanitizeStroke(item, extent));
  if (strokes.some((stroke) => !stroke)) return null;
  const image = raw.image ? sanitizeSymbolImage(raw.image, extent) : null;
  if (raw.image && !image) return null;
  if (!strokes.length && !image) return null;
  const dirs = ["top", "right", "bottom", "left"];
  const ports = [];
  for (let index = 0; index < raw.ports.length; index += 1) {
    const item = raw.ports[index];
    const x = item && symbolNumber(item.x, extent);
    const y = item && symbolNumber(item.y, extent);
    if (x == null || y == null || !dirs.includes(item.dir)) return null;
    ports.push({ id: `n${index + 1}`, x, y, dir: item.dir });
  }
  const symbol = { name, extent, strokes, ports };
  if (image) symbol.image = image;
  return symbol;
}

function imageUnit(value) {
  const number = Number(value);
  if (!Number.isFinite(number) || number < 0 || number > 1) return null;
  return Math.round(number * 10000) / 10000;
}

function sanitizeImageCrop(raw) {
  if (!raw) return null;
  if (typeof raw !== "object") return undefined;
  const x = imageUnit(raw.x);
  const y = imageUnit(raw.y);
  const w = imageUnit(raw.w);
  const h = imageUnit(raw.h);
  if (x == null || y == null || w == null || h == null) return undefined;
  if (w < 0.05 || h < 0.05 || x + w > 1.001 || y + h > 1.001) return undefined;
  if (x <= 0.0001 && y <= 0.0001 && w >= 0.9999 && h >= 0.9999) return null;
  return { x, y, w, h };
}

function sanitizeSymbolImage(image, limit) {
  if (!image || typeof image !== "object") return null;
  const href = String(image.href || "");
  if (!/^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(href) || href.length > 90000) return null;
  const x = symbolNumber(image.x, limit);
  const y = symbolNumber(image.y, limit);
  const w = symbolNumber(image.w, limit);
  const h = symbolNumber(image.h, limit);
  if (x == null || y == null || w == null || h == null) return null;
  if (w < 1 || h < 1 || x + w > limit + 0.01 || y + h > limit + 0.01) return null;
  const crop = sanitizeImageCrop(image.crop);
  if (crop === undefined) return null;
  const picture = { href, x, y, w, h };
  if (crop) picture.crop = crop;
  if (shapeAngle(image)) picture.rotation = shapeAngle(image);
  return picture;
}

function customSymbol(shape) {
  return shape && shape.symbol && Array.isArray(shape.symbol.strokes) ? shape.symbol : null;
}

function customFrame(shape) {
  const caption = String(shape.text || "").trim() ? Math.min(22, shape.h * 0.28) : 0;
  const boxH = Math.max(8, shape.h - caption);
  const size = Math.min(shape.w, boxH);
  return {
    x: shape.x + (shape.w - size) / 2,
    y: shape.y + (boxH - size) / 2,
    size,
    captionTop: shape.y + boxH,
  };
}

function symbolExtentOf(shape) {
  const extent = Number(shape && shape.symbol && shape.symbol.extent);
  if (!Number.isFinite(extent) || extent < 40) return 40;
  return Math.min(160, Math.round(extent * 100) / 100);
}

function customIconPoint(shape, nx, ny) {
  const frame = customFrame(shape);
  const extent = symbolExtentOf(shape);
  return {
    x: frame.x + (Number(nx) / extent) * frame.size,
    y: frame.y + (Number(ny) / extent) * frame.size,
  };
}

function imageCropOf(image) {
  return image && image.crop ? image.crop : { x: 0, y: 0, w: 1, h: 1 };
}

function drawSymbolImage(parent, shape) {
  const image = shape.symbol && shape.symbol.image;
  if (!image || !image.href) return;
  const local = contentShape({ x: image.x, y: image.y, w: image.w, h: image.h, rotation: image.rotation || 0 });
  const origin = customIconPoint(shape, local.x, local.y);
  const far = customIconPoint(shape, local.x + local.w, local.y + local.h);
  const center = customIconPoint(shape, image.x + image.w / 2, image.y + image.h / 2);
  const crop = imageCropOf(image);
  const holder = local.turn
    ? el("g", { transform: `rotate(${local.turn} ${center.x} ${center.y})` }, parent)
    : parent;
  const frame = el("svg", {
    x: origin.x,
    y: origin.y,
    width: Math.max(0.1, far.x - origin.x),
    height: Math.max(0.1, far.y - origin.y),
    viewBox: `${crop.x} ${crop.y} ${crop.w} ${crop.h}`,
    preserveAspectRatio: "none",
    overflow: "hidden",
  }, holder);
  const node = el("image", { x: 0, y: 0, width: 1, height: 1, preserveAspectRatio: "none" }, frame);
  node.setAttribute("href", image.href);
  node.setAttributeNS("http://www.w3.org/1999/xlink", "href", image.href);
}

function drawCustomSymbol(parent, shape, paint) {
  const symbol = customSymbol(shape);
  if (!symbol) return;
  if (!plainDraw) drawSymbolImage(parent, shape);
  for (const stroke of symbol.strokes) {
    const ink = {
      fill: stroke.fill ? paint.stroke : "none",
      stroke: paint.stroke,
      "stroke-width": paint.sw * (stroke.weight === 2 ? 2.2 : 1),
      "stroke-linejoin": "round",
      "stroke-linecap": "round",
      "stroke-dasharray": paint.dash || null,
    };
    if (stroke.kind === "line") {
      const start = customIconPoint(shape, stroke.x1, stroke.y1);
      const end = customIconPoint(shape, stroke.x2, stroke.y2);
      el("line", { x1: start.x, y1: start.y, x2: end.x, y2: end.y, ...ink }, parent);
      continue;
    }
    if (stroke.kind === "polyline") {
      const commands = (stroke.points || []).map((point, index) => {
        const at = customIconPoint(shape, point.x, point.y);
        return `${index === 0 ? "M" : "L"}${at.x} ${at.y}`;
      });
      if (stroke.closed) commands.push("Z");
      if (commands.length) el("path", { d: commands.join(" "), ...ink }, parent);
      continue;
    }
    if (stroke.kind === "text") {
      const at = customIconPoint(shape, stroke.x, stroke.y);
      const frame = customFrame(shape);
      const node = el("text", {
        x: at.x,
        y: at.y,
        "text-anchor": "middle",
        "dominant-baseline": "central",
        "font-family": "Segoe UI, Helvetica Neue, sans-serif",
        "font-size": Math.max(1, ((Number(stroke.size) || 7) / symbolExtentOf(shape)) * frame.size),
        fill: paint.stroke,
      }, parent);
      node.textContent = stroke.text;
      continue;
    }
    const origin = customIconPoint(shape, stroke.x, stroke.y);
    const far = customIconPoint(shape, stroke.x + stroke.w, stroke.y + stroke.h);
    const width = far.x - origin.x;
    const height = far.y - origin.y;
    if (stroke.kind === "ellipse") {
      el("ellipse", {
        cx: origin.x + width / 2,
        cy: origin.y + height / 2,
        rx: Math.abs(width) / 2,
        ry: Math.abs(height) / 2,
        ...ink,
      }, parent);
    } else {
      el("rect", { x: origin.x, y: origin.y, width, height, ...ink }, parent);
    }
  }
}

function drawCustomLabel(parent, shape) {
  const text = String(shape.text || "").trim();
  if (!text) return;
  const frame = customFrame(shape);
  const maxWidth = Math.max(24, shape.w - 8);
  const size = 12;
  const lines = wrapLines(text, maxWidth, size).slice(0, 2);
  const lineHeight = size * 1.25;
  const cx = shape.x + shape.w / 2;
  const anchorY = frame.captionTop + size;
  const node = el("text", {
    x: cx,
    y: anchorY,
    "text-anchor": "middle",
    "font-family": "Segoe UI, Helvetica Neue, sans-serif",
    "font-size": size,
    fill: labelInk(shape),
  }, parent);
  lines.forEach((line, index) => {
    const tspan = el("tspan", { x: cx, dy: index === 0 ? 0 : lineHeight }, node);
    tspan.textContent = line;
  });
  keepTextUpright(node, cx, anchorY + ((lines.length - 1) * lineHeight) / 2, shape.turn);
}

function drawOutline(parent, shape, paint) {
  const { x, y, w, h } = shape;
  const right = x + w;
  const bottom = y + h;
  const cx = x + w / 2;
  const cy = y + h / 2;
  const common = {
    fill: paint.fill,
    stroke: paint.stroke,
    "stroke-width": paint.sw,
    "stroke-linejoin": "round",
    "stroke-dasharray": paint.dash || null,
  };
  if (shape.image && shape.type !== "lane" && shape.type !== "legend" && shape.type !== "bus") {
    const node = el("image", {
      x,
      y,
      width: w,
      height: h,
      preserveAspectRatio: "none",
    }, parent);
    node.setAttribute("href", shape.image);
    node.setAttributeNS("http://www.w3.org/1999/xlink", "href", shape.image);
    common.fill = "none";
  }
  if (shape.type === "legend") {
    drawLegend(parent, shape, paint);
    return;
  }
  if (shape.type === "lane") {
    drawLane(parent, shape, paint);
    return;
  }
  if (shape.type === "bus") {
    el("line", {
      x1: x,
      y1: cy,
      x2: right,
      y2: cy,
      fill: "none",
      stroke: paint.stroke,
      "stroke-width": Math.max(paint.sw, 2.5),
      "stroke-linecap": "round",
      "stroke-dasharray": paint.dash || null,
    }, parent);
    return;
  }
  if (customSymbol(shape)) {
    drawCustomSymbol(parent, shape, paint);
    return;
  }
  const pack = symbolPack(shape.type);
  if (pack) {
    const target = paint.dash ? el("g", { "stroke-dasharray": paint.dash }, parent) : parent;
    pack.draw(target, shape, paint);
    return;
  }
  if (shape.type === "decision") {
    el("polygon", { points: `${cx},${y} ${right},${cy} ${cx},${bottom} ${x},${cy}`, ...common }, parent);
    return;
  }
  if (shape.type === "terminator" || shape.type === "onpage") {
    el("ellipse", { cx, cy, rx: w / 2, ry: h / 2, ...common }, parent);
    return;
  }
  if (shape.type === "subprocess") {
    el("rect", { x, y, width: w, height: h, rx: 4, ...common }, parent);
    const inset = Math.min(16, w * 0.12);
    el("line", { x1: x + inset, y1: y, x2: x + inset, y2: bottom, stroke: paint.stroke, "stroke-width": paint.sw, "stroke-dasharray": paint.dash || null }, parent);
    el("line", { x1: right - inset, y1: y, x2: right - inset, y2: bottom, stroke: paint.stroke, "stroke-width": paint.sw, "stroke-dasharray": paint.dash || null }, parent);
    return;
  }
  if (shape.type === "document") {
    const wave = Math.min(16, h * 0.18);
    const d = [
      `M ${x} ${y}`,
      `L ${right} ${y}`,
      `L ${right} ${bottom - wave}`,
      `Q ${x + w * 0.75} ${bottom - wave * 2.3} ${cx} ${bottom - wave * 0.3}`,
      `Q ${x + w * 0.25} ${bottom + wave * 0.85} ${x} ${bottom - wave}`,
      "Z",
    ].join(" ");
    el("path", { d, ...common }, parent);
    return;
  }
  if (shape.type === "data") {
    const slant = Math.min(28, w * 0.18);
    el("polygon", {
      points: `${x + slant},${y} ${right},${y} ${right - slant},${bottom} ${x},${bottom}`,
      ...common,
    }, parent);
    return;
  }
  if (shape.type === "database") {
    const ry = Math.max(7, Math.min(16, h * 0.16));
    const body = [
      `M ${x} ${y + ry}`,
      `L ${x} ${bottom - ry}`,
      `A ${w / 2} ${ry} 0 0 0 ${right} ${bottom - ry}`,
      `L ${right} ${y + ry}`,
    ].join(" ");
    el("path", { d: body, ...common }, parent);
    el("ellipse", { cx, cy: y + ry, rx: w / 2, ry, ...common }, parent);
    return;
  }
  if (shape.type === "preparation") {
    const inset = Math.min(28, w * 0.2);
    el("polygon", {
      points: `${x + inset},${y} ${right - inset},${y} ${right},${cy} ${right - inset},${bottom} ${x + inset},${bottom} ${x},${cy}`,
      ...common,
    }, parent);
    return;
  }
  if (shape.type === "manual") {
    const slant = Math.min(22, h * 0.28);
    el("polygon", { points: `${x},${y + slant} ${right},${y} ${right},${bottom} ${x},${bottom}`, ...common }, parent);
    return;
  }
  if (shape.type === "delay") {
    const radius = Math.min(h / 2, w * 0.42);
    const d = [
      `M ${x} ${y}`,
      `L ${right - radius} ${y}`,
      `A ${radius} ${h / 2} 0 0 1 ${right - radius} ${bottom}`,
      `L ${x} ${bottom}`,
      "Z",
    ].join(" ");
    el("path", { d, ...common }, parent);
    return;
  }
  if (shape.type === "offpage") {
    const point = Math.min(28, w * 0.24);
    el("polygon", {
      points: `${x},${y} ${right - point},${y} ${right},${cy} ${right - point},${bottom} ${x},${bottom}`,
      ...common,
    }, parent);
    return;
  }
  if (shape.type === "text") {
    if (!shape.bare || paint.selected) {
      el("rect", {
        x, y, width: w, height: h, rx: 2,
        ...common,
        "stroke-dasharray": shape.dashed ? "5 4" : (paint.selected ? null : "4 3"),
      }, parent);
    }
    return;
  }
  el("rect", { x, y, width: w, height: h, rx: Number(shape.radius) > 0 ? shape.radius : 6, ...common }, parent);
}

function drawDecisionSides(parent, shape) {
  const caption = {
    fill: "#6f675e",
    "font-family": "Segoe UI, Helvetica Neue, sans-serif",
    "font-size": 12,
    "font-weight": 600,
  };
  const yes = el("text", {
    x: shape.x + shape.w / 2 + 8,
    y: shape.y + shape.h + 16,
    "text-anchor": "start",
    ...caption,
  }, parent);
  yes.textContent = ui("yes");
  keepTextUpright(yes, shape.x + shape.w / 2 + 8, shape.y + shape.h + 16, shape.turn);
  const dragging = state.gesture && state.gesture.type === "no-side" && state.gesture.armed && state.gesture.id === shape.id;
  if (dragging) return;
  const side = noSideOf(shape);
  const noX = side === "left" ? shape.x - 8 : shape.x + shape.w + 8;
  const noY = shape.y + shape.h / 2 - 8;
  const no = el("text", {
    x: noX,
    y: noY,
    "text-anchor": side === "left" ? "end" : "start",
    ...caption,
  }, parent);
  no.textContent = ui("no");
  keepTextUpright(no, noX, noY, shape.turn);
}

function keepTextUpright(node, x, y, angle) {
  if (!angle) return;
  node.setAttribute("transform", `rotate(${-angle} ${x} ${y})`);
}

function drawShapeBody(parent, shape) {
  const paint = shapePaint(shape);
  const local = contentShape(shape);
  let target = parent;
  if (local.turn) {
    const center = shapeCenter(shape);
    target = el("g", { transform: `rotate(${local.turn} ${center.x} ${center.y})` }, parent);
  }
  const flip = flipTransform(local);
  const outlineParent = flip ? el("g", { transform: flip }, target) : target;
  drawOutline(outlineParent, local, paint);
  if (local.type !== "lane") drawLabel(target, local);
  if (local.type === "decision") drawDecisionSides(target, local);
  const label = shape.type === "legend"
    ? ui("legend")
    : shape.type === "decision"
      ? `${shape.text || labelFor("decision")}. ${ui(noSideOf(shape) === "left" ? "decision-exits-left" : "decision-exits")}`
      : (shape.text || labelFor(shape.type));
  el("rect", {
    x: shape.x,
    y: shape.y,
    width: shape.w,
    height: shape.h,
    fill: "transparent",
    stroke: "none",
    role: "button",
    "aria-label": label,
  }, parent);
}

function wirePair(connector) {
  const from = getShape(connector.fromId);
  const to = getShape(connector.toId);
  const marked = (shape) => Boolean(shape && (symbolPack(shape.type) || customSymbol(shape)));
  return Boolean(marked(from) && marked(to));
}

function knownEnds(value) {
  return value === "none" || value === "end" || value === "both";
}

function connectorEnds(connector) {
  if (knownEnds(connector.ends)) return connector.ends;
  return wirePair(connector) ? "none" : "end";
}

function shownConnectorEnds() {
  const selected = state.selection && state.selection.kind === "connector"
    ? getConnector(state.selection.id)
    : null;
  if (selected) return knownEnds(selected.ends) ? selected.ends : "auto";
  return state.connectorEnds;
}

const CONNECTOR_INK = "#1c1915";

function connectorStroke(connector, preview) {
  if (preview) return "#7aa0c4";
  return laneHex(connector.color) || CONNECTOR_INK;
}

function selectedConnector() {
  if (!state.selection || state.selection.kind !== "connector") return null;
  return getConnector(state.selection.id);
}

function paintSelectedConnector(value) {
  const connector = selectedConnector();
  if (!connector) return false;
  const color = laneHex(value);
  const stored = color && color !== CONNECTOR_INK ? color : "";
  if (stored) {
    if (connector.color === stored) return false;
    connector.color = stored;
  } else if (connector.color) {
    delete connector.color;
  } else return false;
  return true;
}

function paintSelectedConnectorInk(value) {
  const connector = selectedConnector();
  if (!connector) return false;
  const color = laneHex(value);
  const stored = color && color !== CONNECTOR_INK ? color : "";
  if (stored) {
    if (connector.ink === stored) return false;
    connector.ink = stored;
  } else if (connector.ink) {
    delete connector.ink;
  } else return false;
  return true;
}

function arrowMarkerAttrs(ends) {
  if (ends === "none") return {};
  const attrs = {};
  if (ends === "end" || ends === "both") attrs["marker-end"] = "url(#arrow)";
  if (ends === "both") attrs["marker-start"] = "url(#arrow-start)";
  return attrs;
}

function addArrowMarkers(defs) {
  for (const [suffix, orient] of [["", "auto"], ["-start", "auto-start-reverse"]]) {
    const marker = el("marker", {
      id: "arrow" + suffix,
      viewBox: "0 0 12 10",
      refX: "11",
      refY: "5",
      markerWidth: "12",
      markerHeight: "10",
      orient,
      markerUnits: "userSpaceOnUse",
    }, defs);
    el("path", { d: "M0 0 L12 5 L0 10 Z", fill: "context-stroke" }, marker);
  }
}

function drawConnector(parent, connector, options = {}) {
  const points = connectorPoints(connector);
  if (!points) return;
  const selected = !plainDraw && state.selection && state.selection.kind === "connector" && state.selection.id === connector.id;
  const weight = shapeStroke(connector);
  const path = el("path", {
    d: toPath(points),
    fill: "none",
    stroke: connectorStroke(connector, options.preview),
    "stroke-width": selected ? weight + 0.7 : weight,
    "stroke-linejoin": "round",
    "stroke-linecap": "round",
    "stroke-dasharray": options.preview || connector.dashed ? "5 4" : "0",
    "data-connector-id": connector.id,
    ...arrowMarkerAttrs(connectorEnds(connector)),
  }, parent);
  path.dataset.connectorId = connector.id;
  const label = String(connector.text || "").trim();
  if (!label || options.preview) return;
  const mid = midpoint(points);
  const width = textWidth(label, 12) + 12;
  const ink = laneHex(connector.ink) || CONNECTOR_INK;
  const chip = labelChip(ink);
  el("rect", {
    x: mid.x - width / 2,
    y: mid.y - 9,
    width,
    height: 18,
    rx: 4,
    fill: chip,
    stroke: chip === "#1c1915" ? "#3a342c" : "#e2dcd2",
  }, parent);
  const text = el("text", {
    x: mid.x,
    y: mid.y,
    "text-anchor": "middle",
    "dominant-baseline": "middle",
    "font-family": "Segoe UI, Helvetica Neue, sans-serif",
    "font-size": 12,
    fill: ink,
  }, parent);
  text.textContent = label;
}

function portsVisible(shape) {
  if (shape.type === "legend" || shape.type === "lane") return false;
  if (state.tool === "connect") return true;
  if (state.gesture && (state.gesture.type === "connect" || state.gesture.type === "rewire")) return true;
  if (state.selection && state.selection.kind === "shape" && selectedShapeIds().length === 1 && state.selection.id === shape.id) return true;
  return state.hover && state.hover.kind === "shape" && state.hover.id === shape.id;
}

function drawPageBackground(parent) {
  const background = state.doc.background;
  if (!background) return;
  const local = contentShape(background);
  const center = shapeCenter(background);
  const target = local.turn
    ? el("g", { transform: `rotate(${local.turn} ${center.x} ${center.y})` }, parent)
    : parent;
  const node = el("image", {
    x: local.x,
    y: local.y,
    width: local.w,
    height: local.h,
    preserveAspectRatio: "none",
  }, target);
  node.setAttribute("href", background.href);
  node.setAttributeNS("http://www.w3.org/1999/xlink", "href", background.href);
}

function drawChrome(parent) {
  if (state.selection && state.selection.kind === "shape" && selectedShapeIds().length > 1) {
    const pad = 4 / state.view.scale;
    const dash = `${5 / state.view.scale} ${4 / state.view.scale}`;
    for (const id of selectedShapeIds()) {
      const shape = getShape(id);
      if (!shape) continue;
      el("rect", {
        x: shape.x - pad,
        y: shape.y - pad,
        width: shape.w + pad * 2,
        height: shape.h + pad * 2,
        fill: "none",
        stroke: "#184e86",
        "stroke-width": 1.5 / state.view.scale,
        "stroke-dasharray": dash,
        "pointer-events": "none",
      }, parent);
    }
  }
  const frame = selectedFrame();
  if (!frame) return;
  if (state.selection.kind === "background") {
    el("rect", {
      x: frame.x,
      y: frame.y,
      width: frame.w,
      height: frame.h,
      fill: "none",
      stroke: "#184e86",
      "stroke-width": 1.5 / state.view.scale,
      "stroke-dasharray": `${5 / state.view.scale} ${4 / state.view.scale}`,
    }, parent);
  }
  const corners = [
    ["nw", frame.x, frame.y],
    ["ne", frame.x + frame.w, frame.y],
    ["se", frame.x + frame.w, frame.y + frame.h],
    ["sw", frame.x, frame.y + frame.h],
  ];
  const size = 8 / state.view.scale;
  const label = state.selection.kind === "background" ? ui("background") : (frame.text || labelFor(frame.type));
  for (const [name, x, y] of corners) {
    el("rect", {
      x: x - size / 2,
      y: y - size / 2,
      width: size,
      height: size,
      fill: "#fffcf7",
      stroke: "#184e86",
      "stroke-width": 1.5 / state.view.scale,
      "data-handle": name,
      role: "button",
      "aria-label": ui("resize", { name: label, corner: ui("corner-" + name) }),
    }, parent);
  }
}

function contentBounds() {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const include = (x, y) => {
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
  };
  for (const shape of state.doc.shapes) {
    include(shape.x, shape.y);
    include(shape.x + shape.w, shape.y + shape.h);
    if (shape.type === "decision") {
      const outward = noSideOf(shape) === "left" ? shape.x - 40 : shape.x + shape.w + 40;
      include(outward, shape.y + shape.h / 2 - 8);
      include(shape.x + shape.w / 2, shape.y + shape.h + 20);
    }
  }
  for (const connector of state.doc.connectors) {
    const points = connectorPoints(connector);
    if (!points) continue;
    for (const point of points) include(point.x, point.y);
  }
  const background = state.doc.background;
  if (background) {
    include(background.x, background.y);
    include(background.x + background.w, background.y + background.h);
  }
  if (!Number.isFinite(minX)) return { x: 0, y: 0, w: 320, h: 180 };
  const pad = 32;
  return { x: minX - pad, y: minY - pad, w: maxX - minX + pad * 2, h: maxY - minY + pad * 2 };
}

function drawDiagram(parent, interactive) {
  const pictureFront = Boolean(state.doc.background && state.doc.background.front);
  if (!pictureFront) drawPageBackground(parent);
  for (const shape of state.doc.shapes) {
    if (shape.type !== "lane") continue;
    const group = el("g", { "data-shape-id": shape.id, role: "group", "aria-label": shape.text || shape.type }, parent);
    drawShapeBody(group, shape);
  }
  for (const connector of state.doc.connectors) drawConnector(parent, connector);
  for (const shape of state.doc.shapes) {
    if (shape.type === "lane") continue;
    const group = el("g", { "data-shape-id": shape.id, role: "group", "aria-label": shape.text || shape.type }, parent);
    drawShapeBody(group, shape);
  }
  if (pictureFront) drawPageBackground(parent);
  if (interactive) drawPreview(parent);
  if (interactive) drawChrome(parent);
  if (interactive) drawConnectorHandles(parent);
}

function bendGrips(points) {
  const grips = [];
  if (!points) return grips;
  for (let index = 0; index < points.length - 1; index += 1) {
    const a = points[index];
    const b = points[index + 1];
    if (Math.hypot(b.x - a.x, b.y - a.y) < 16) continue;
    grips.push({
      kind: "bend",
      segment: index,
      x: (a.x + b.x) / 2,
      y: (a.y + b.y) / 2,
      axis: segmentHorizontal(a, b) ? "h" : "v",
    });
  }
  return grips;
}

function connectorHandles(connector) {
  const points = connectorPoints(connector);
  if (!points || points.length < 2) return [];
  return [
    { kind: "from", x: points[0].x, y: points[0].y },
    { kind: "to", x: points[points.length - 1].x, y: points[points.length - 1].y },
    ...bendGrips(points),
  ];
}

function drawConnectorHandles(parent) {
  const connector = selectedConnector();
  if (!connector || state.tool !== "select") return;
  const size = 8 / state.view.scale;
  for (const handle of connectorHandles(connector)) {
    if (handle.kind === "bend") {
      el("rect", {
        x: handle.x - size / 2,
        y: handle.y - size / 2,
        width: size,
        height: size,
        fill: "#fffcf7",
        stroke: "#184e86",
        "stroke-width": 1.5 / state.view.scale,
        transform: `rotate(45 ${handle.x} ${handle.y})`,
      }, parent);
    } else {
      el("circle", {
        cx: handle.x,
        cy: handle.y,
        r: size / 2,
        fill: "#184e86",
        stroke: "#fffcf7",
        "stroke-width": 1.5 / state.view.scale,
      }, parent);
    }
  }
}

function drawNoDrag(parent, gesture) {
  const shape = getShape(gesture.id);
  if (!shape) return;
  const side = noSideAt(shape, gesture.pointer);
  const slot = noCaptionPoint(shape, side);
  const slotText = el("text", {
    x: slot.x,
    y: slot.y,
    "text-anchor": side === "left" ? "end" : "start",
    fill: "#184e86",
    opacity: 0.35,
    "font-family": "Segoe UI, Helvetica Neue, sans-serif",
    "font-size": 12,
    "font-weight": 600,
  }, parent);
  slotText.textContent = ui("no");
  const ghost = el("text", {
    x: gesture.pointer.x,
    y: gesture.pointer.y,
    "text-anchor": "middle",
    "dominant-baseline": "middle",
    fill: "#184e86",
    "font-family": "Segoe UI, Helvetica Neue, sans-serif",
    "font-size": 12,
    "font-weight": 700,
  }, parent);
  ghost.textContent = ui("no");
}

function drawPreview(parent) {
  const gesture = state.gesture;
  if (!gesture) return;
  if (gesture.type === "no-side" && gesture.armed) {
    drawNoDrag(parent, gesture);
    return;
  }
  if (gesture.type === "marquee" && gesture.armed) {
    const x = Math.min(gesture.start.x, gesture.pointer.x);
    const y = Math.min(gesture.start.y, gesture.pointer.y);
    const w = Math.abs(gesture.pointer.x - gesture.start.x);
    const h = Math.abs(gesture.pointer.y - gesture.start.y);
    el("rect", {
      x, y, width: w, height: h,
      fill: "rgba(24, 78, 134, 0.12)",
      stroke: "#184e86",
      "stroke-width": 1.5 / state.view.scale,
      "stroke-dasharray": `${5 / state.view.scale} ${4 / state.view.scale}`,
    }, parent);
    return;
  }
  if (gesture.type === "bus" && gesture.pointer) {
    const x1 = maybeSnap(Math.min(gesture.sx, gesture.pointer.x));
    const x2 = maybeSnap(Math.max(gesture.sx, gesture.pointer.x));
    const y = maybeSnap(gesture.sy);
    el("line", {
      x1, y1: y, x2, y2: y,
      fill: "none",
      stroke: "#184e86",
      "stroke-width": 2.5,
      "stroke-linecap": "round",
      "stroke-dasharray": "6 4",
    }, parent);
    return;
  }
  if (gesture.type === "rewire") {
    const connector = getConnector(gesture.id);
    if (!connector) return;
    const fixedId = gesture.end === "from" ? connector.toId : connector.fromId;
    const fixedPort = gesture.end === "from" ? connector.toPort : connector.fromPort;
    const shape = getShape(fixedId);
    if (!shape) return;
    el("path", {
      d: toPath(previewPoints(shape, fixedPort, gesture.pointer)),
      fill: "none",
      stroke: "#7aa0c4",
      "stroke-width": 1.7,
      "stroke-linejoin": "round",
      "stroke-linecap": "round",
      "stroke-dasharray": "5 4",
    }, parent);
    return;
  }
  if (gesture.type !== "connect") return;
  const shape = getShape(gesture.fromId);
  if (!shape) return;
  const previewEnds = state.connectorEnds === "auto" ? "end" : state.connectorEnds;
  el("path", {
    d: toPath(previewPoints(shape, gesture.fromPort, gesture.pointer)),
    fill: "none",
    stroke: "#7aa0c4",
    "stroke-width": 1.7,
    "stroke-linejoin": "round",
    "stroke-linecap": "round",
    "stroke-dasharray": "5 4",
    ...arrowMarkerAttrs(previewEnds),
  }, parent);
}

function fitLegends() {
  for (const shape of state.doc.shapes) {
    if (shape.type !== "legend") continue;
    const layout = legendLayout(legendMasters(shape));
    shape.w = layout.w;
    shape.h = layout.h;
  }
}

function showPage(index) {
  if (index < 0 || index >= state.pages.length || index === state.page) return;
  closeEditor(true);
  state.page = index;
  state.doc = state.pages[index];
  state.selection = null;
  state.renamingPage = -1;
  render();
}

function addPage() {
  const before = serialize();
  closeEditor(true);
  const page = blankPage(state.pages.length + 1);
  state.pages.push(page);
  state.page = state.pages.length - 1;
  state.doc = page;
  state.selection = null;
  commitChange(before);
  render();
}

function uniquePageName(name) {
  const base = String(name || "").trim() || ui("page-name", { n: state.page + 1 });
  const taken = new Set(state.pages.map((page) => String(page.name || "").trim().toLowerCase()));
  let n = 2;
  let next = `${base} ${n}`;
  while (taken.has(next.toLowerCase())) {
    n += 1;
    next = `${base} ${n}`;
  }
  return next.slice(0, 80);
}

function duplicatePage() {
  const before = serialize();
  closeEditor(true);
  const copy = pageFromRaw(pagePayload(state.doc), state.page + 1);
  copy.name = uniquePageName(state.doc.name);
  state.pages.splice(state.page + 1, 0, copy);
  state.page += 1;
  state.doc = copy;
  state.selection = null;
  commitChange(before);
  render();
  setStatus(ui("page-copied", { name: copy.name }));
}

function pageIndexNamed(label) {
  const wanted = String(label || "").split("\n")[0].trim().toLowerCase();
  if (!wanted) return -1;
  return state.pages.findIndex((page, index) => {
    const stored = String(page.name || "").trim().toLowerCase();
    const shown = pageTitle(page.name, index + 1).trim().toLowerCase();
    return stored === wanted || shown === wanted;
  });
}

function jumpFromOffpage(shape) {
  if (!shape || shape.type !== "offpage") return false;
  const index = pageIndexNamed(shape.text);
  if (index < 0) return false;
  const name = pageTitle(state.pages[index].name, index + 1);
  if (index === state.page) {
    setStatus(ui("page-here", { name }));
    return true;
  }
  showPage(index);
  setStatus(ui("page-jumped", { name: state.doc.name }));
  return true;
}

function closePage(index) {
  if (state.pages.length < 2 || index < 0 || index >= state.pages.length) return;
  const before = serialize();
  closeEditor(false);
  const current = state.page;
  state.pages.splice(index, 1);
  state.page = index < current ? current - 1 : Math.min(current, state.pages.length - 1);
  state.doc = state.pages[state.page];
  state.selection = null;
  commitChange(before);
  render();
}

let renameBefore = "";

function commitRename(cancel) {
  const index = state.renamingPage;
  if (index < 0) return;
  const input = document.querySelector(".page-tab-rename");
  const page = state.pages[index];
  state.renamingPage = -1;
  if (!cancel && page && input) {
    const next = input.value.trim().slice(0, 80);
    if (next && next !== page.name && renameBefore) {
      page.name = next;
      commitChange(renameBefore);
    }
  }
  renderPageTabs();
}

function beginRename(index) {
  if (!state.pages[index]) return;
  renameBefore = serialize();
  state.renamingPage = index;
  renderPageTabs();
  const input = document.querySelector(".page-tab-rename");
  if (!input) return;
  input.focus();
  input.select();
}

function renderPageTabs() {
  const bar = document.getElementById("page-tabs");
  if (!bar) return;
  const editing = bar.querySelector(".page-tab-rename");
  if (editing && state.renamingPage >= 0) {
    if (editing === document.activeElement) return;
    const page = state.pages[state.renamingPage];
    const next = editing.value.trim().slice(0, 80);
    state.renamingPage = -1;
    if (page && next && next !== page.name && renameBefore) {
      page.name = next;
      commitChange(renameBefore);
    }
  }
  bar.replaceChildren();
  state.pages.forEach((page, index) => {
    const tab = document.createElement("div");
    tab.className = "page-tab" + (index === state.page ? " is-active" : "");
    if (state.renamingPage === index) {
      const input = document.createElement("input");
      input.className = "page-tab-rename";
      input.value = page.name || "";
      input.setAttribute("aria-label", ui("page-rename"));
      input.maxLength = 80;
      input.addEventListener("blur", () => commitRename(false));
      input.addEventListener("keydown", (event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          input.blur();
        } else if (event.key === "Escape") {
          event.preventDefault();
          commitRename(true);
        }
      });
      tab.appendChild(input);
    } else {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "page-tab-name";
      button.setAttribute("role", "tab");
      button.setAttribute("aria-selected", index === state.page ? "true" : "false");
      button.textContent = page.name || ui("page-name", { n: index + 1 });
      button.title = ui("page-rename-hint");
      button.addEventListener("click", () => {
        if (index === state.page) beginRename(index);
        else showPage(index);
      });
      button.addEventListener("dblclick", (event) => {
        event.preventDefault();
        beginRename(index);
      });
      tab.appendChild(button);
    }
    if (state.pages.length > 1 && state.renamingPage !== index) {
      const close = document.createElement("button");
      close.type = "button";
      close.className = "page-tab-close";
      close.textContent = "×";
      close.title = ui("page-close");
      close.setAttribute("aria-label", ui("page-close"));
      close.addEventListener("click", (event) => {
        event.stopPropagation();
        closePage(index);
      });
      tab.appendChild(close);
    }
    bar.appendChild(tab);
  });
  const add = document.createElement("button");
  add.type = "button";
  add.className = "page-tab-add";
  add.textContent = "+";
  add.title = ui("page-add");
  add.setAttribute("aria-label", ui("page-add"));
  add.addEventListener("click", addPage);
  const copy = document.createElement("button");
  copy.type = "button";
  copy.className = "page-tab-copy";
  copy.innerHTML = `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><rect x="8" y="8" width="11" height="11" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><path d="M6 16V6.5A1.5 1.5 0 0 1 7.5 5H16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>`;
  copy.title = ui("page-copy");
  copy.setAttribute("aria-label", ui("page-copy"));
  copy.addEventListener("click", duplicatePage);
  bar.appendChild(copy);
  bar.appendChild(add);
}

function render() {
  fitLegends();
  while (svg.firstChild) svg.removeChild(svg.firstChild);
  const defs = el("defs", {}, svg);
  const pattern = el("pattern", {
    id: "grid",
    width: GRID,
    height: GRID,
    patternUnits: "userSpaceOnUse",
  }, defs);
  el("path", {
    d: `M ${GRID} 0 L 0 0 0 ${GRID}`,
    fill: "none",
    stroke: "#ece7de",
    "stroke-width": 1 / state.view.scale,
  }, pattern);
  addArrowMarkers(defs);

  const viewport = el("g", {
    id: "viewport",
    transform: `translate(${state.view.x} ${state.view.y}) scale(${state.view.scale})`,
  }, svg);
  el("rect", {
    x: -8000,
    y: -8000,
    width: 16000,
    height: 16000,
    fill: "url(#grid)",
  }, viewport);
  drawDiagram(viewport, true);
  updateChrome();
  syncPortButtons();
  renderPageTabs();
  if (state.editor) positionEditor();
}

function onPortPointerDown(event) {
  if (event.button !== 0) return;
  if (modifierHeld(event)) return;
  event.preventDefault();
  event.stopPropagation();
  const shapeTarget = { kind: "shape", id: event.currentTarget.dataset.shapeId };
  if (wantsTextEdit(event, shapeTarget)) {
    editOnUp = shapeTarget;
    state.gesture = null;
    return;
  }
  const fromId = event.currentTarget.dataset.shapeId;
  const fromPort = event.currentTarget.dataset.port;
  state.gesture = {
    type: "connect",
    fromId,
    fromPort,
    pointer: clientToWorld(event.clientX, event.clientY),
    before: serialize(),
  };
  state.selection = { kind: "shape", id: fromId };
  wrap.setPointerCapture(event.pointerId);
  wrap.style.cursor = "crosshair";
  render();
}

function syncPortButtons() {
  if (nativePortDrag) return;
  const needed = new Map();
  for (const shape of state.doc.shapes) {
    if (!portsVisible(shape)) continue;
    for (const port of shapePorts(shape)) needed.set(`${shape.id}:${port}`, { shape, port });
  }
  for (const node of [...wrap.querySelectorAll(".port-hit")]) {
    if (!needed.has(node.dataset.key)) node.remove();
  }
  for (const [key, info] of needed) {
    let node = wrap.querySelector(`.port-hit[data-key="${key}"]`);
    if (!node) {
      node = document.createElement("button");
      node.type = "button";
      node.className = "port-hit";
      node.draggable = false;
      node.dataset.key = key;
      node.dataset.shapeId = info.shape.id;
      node.dataset.port = info.port;
      node.addEventListener("pointerdown", onPortPointerDown);
      node.addEventListener("dragstart", (dragEvent) => dragEvent.preventDefault());
      wrap.appendChild(node);
    }
    const numbered = /^(?:p|n)(\d+)$/.exec(String(info.port));
    const label = numbered
      ? ui("air-port", { name: info.shape.text || labelFor(info.shape.type), n: numbered[1] })
      : ui("port", { name: info.shape.text || labelFor(info.shape.type), side: ui(info.port) });
    node.setAttribute("aria-label", label);
    node.title = label;
    const hot = state.hover && state.hover.kind === "port" && state.hover.id === info.shape.id && state.hover.port === info.port;
    node.classList.toggle("is-hot", Boolean(hot));
    const point = worldToWrap(portPoint(info.shape, info.port));
    node.style.left = `${point.x}px`;
    node.style.top = `${point.y}px`;
  }
}

function updateChrome() {
  selectButton.setAttribute("aria-pressed", state.tool === "select" ? "true" : "false");
  connectButton.setAttribute("aria-pressed", state.tool === "connect" ? "true" : "false");
  busButton.setAttribute("aria-pressed", state.tool === "bus" ? "true" : "false");
  undoButton.disabled = state.past.length === 0;
  redoButton.disabled = state.future.length === 0;
  zoomLabel.textContent = `${Math.round(state.view.scale * 100)}%`;
  const shownEnds = shownConnectorEnds();
  if (endsSelect.value !== shownEnds) endsSelect.value = shownEnds;
  saveButton.classList.toggle("is-dirty", serialize() !== state.savedSnapshot);
  const lanes = selectedLanes();
  laneColorWrap.hidden = lanes.length === 0;
  if (lanes.length && document.activeElement !== laneColorInput) {
    const current = laneHex(lanes[lanes.length - 1].color) || LANE_HEAD;
    if (laneHex(laneColorInput.value) !== current) laneColorInput.value = current;
    for (const swatch of laneSwatches) {
      const wanted = laneHex(swatch.dataset.color) || LANE_HEAD;
      const matched = lanes.every((lane) => (laneHex(lane.color) || LANE_HEAD) === wanted);
      swatch.setAttribute("aria-pressed", matched ? "true" : "false");
    }
  }
  const colored = selectedColorShapes();
  shapeColorWrap.hidden = colored.length === 0;
  const decisions = colored.filter((shape) => shape.type === "decision");
  if (decisionSide) {
    decisionSide.hidden = decisions.length === 0;
    if (decisions.length) {
      const sides = new Set(decisions.map(noSideOf));
      const side = sides.size === 1 ? [...sides][0] : "";
      for (const button of decisionSideButtons) {
        button.setAttribute("aria-pressed", button.dataset.side === side ? "true" : "false");
      }
    }
  }
  const editingShapeColor = document.activeElement === shapeFillInput
    || document.activeElement === shapeLineInput
    || document.activeElement === shapeInkInput;
  if (colored.length && !editingShapeColor) {
    const fill = laneHex(colored[colored.length - 1].fill) || SHAPE_PAPER;
    const line = laneHex(colored[colored.length - 1].line) || SHAPE_LINE;
    const ink = laneHex(colored[colored.length - 1].ink) || labelInk(colored[colored.length - 1]);
    if (laneHex(shapeFillInput.value) !== fill) shapeFillInput.value = fill;
    if (laneHex(shapeLineInput.value) !== line) shapeLineInput.value = line;
    if (laneHex(shapeInkInput.value) !== ink) shapeInkInput.value = ink;
    for (const swatch of shapeSwatches) {
      const wanted = laneHex(swatch.dataset.color) || "";
      const matched = colored.every((shape) => (laneHex(shape.fill) || "") === wanted);
      swatch.setAttribute("aria-pressed", matched ? "true" : "false");
    }
    for (const swatch of lineSwatches) {
      const wanted = laneHex(swatch.dataset.color) || SHAPE_LINE;
      const matched = colored.every((shape) => !shape.noLine && (laneHex(shape.line) || SHAPE_LINE) === wanted);
      swatch.setAttribute("aria-pressed", matched ? "true" : "false");
    }
    for (const swatch of textSwatches) {
      const wanted = laneHex(swatch.dataset.color) || "";
      const matched = colored.every((shape) => (laneHex(shape.ink) || "") === wanted);
      swatch.setAttribute("aria-pressed", matched ? "true" : "false");
    }
    markStrokeButtons(
      storedWeight(colored[colored.length - 1]),
      colored.every((shape) => shape.dashed),
      colored.every((shape) => storedWeight(shape) === storedWeight(colored[colored.length - 1])),
    );
  }
  const connector = selectedConnector();
  connectorColorWrap.hidden = !connector;
  if (connector && document.activeElement !== connectorColorInput) {
    const current = laneHex(connector.color) || CONNECTOR_INK;
    if (laneHex(connectorColorInput.value) !== current) connectorColorInput.value = current;
    for (const swatch of connectorSwatches) {
      const wanted = laneHex(swatch.dataset.color) || CONNECTOR_INK;
      swatch.setAttribute("aria-pressed", current === wanted ? "true" : "false");
    }
  }
  if (connector && connectorInkInput && document.activeElement !== connectorInkInput) {
    const ink = laneHex(connector.ink) || CONNECTOR_INK;
    if (laneHex(connectorInkInput.value) !== ink) connectorInkInput.value = ink;
    for (const swatch of connectorInkSwatches) {
      const wanted = laneHex(swatch.dataset.color) || CONNECTOR_INK;
      swatch.setAttribute("aria-pressed", ink === wanted ? "true" : "false");
    }
  }
  if (connector && !selectedColorShapes().length) {
    markStrokeButtons(storedWeight(connector), Boolean(connector.dashed), true);
  }
  const painting = Boolean(state.format && state.format.armed && state.tool === "select");
  formatButton.setAttribute("aria-pressed", painting ? "true" : "false");
  wrap.classList.toggle("is-format", painting);
  wrap.classList.toggle("is-connect", state.tool === "connect" && !(state.gesture && state.gesture.type === "pan"));
  wrap.classList.toggle("is-pan", Boolean(state.gesture && state.gesture.type === "pan"));
}

function clientToWorld(clientX, clientY) {
  const rect = svg.getBoundingClientRect();
  return {
    x: (clientX - rect.left - state.view.x) / state.view.scale,
    y: (clientY - rect.top - state.view.y) / state.view.scale,
  };
}

function worldToWrap(point) {
  const svgRect = svg.getBoundingClientRect();
  const wrapRect = wrap.getBoundingClientRect();
  return {
    x: svgRect.left + state.view.x + point.x * state.view.scale - wrapRect.left,
    y: svgRect.top + state.view.y + point.y * state.view.scale - wrapRect.top,
  };
}

function distanceToSegment(point, a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lengthSquared = dx * dx + dy * dy;
  if (lengthSquared === 0) return Math.hypot(point.x - a.x, point.y - a.y);
  let t = ((point.x - a.x) * dx + (point.y - a.y) * dy) / lengthSquared;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(point.x - (a.x + t * dx), point.y - (a.y + t * dy));
}

function hitShapeBody(shape, point) {
  const cx = shape.x + shape.w / 2;
  const cy = shape.y + shape.h / 2;
  if (shape.type === "decision") {
    return Math.abs(point.x - cx) / (shape.w / 2) + Math.abs(point.y - cy) / (shape.h / 2) <= 1;
  }
  if (shape.type === "terminator" || shape.type === "onpage") {
    const dx = (point.x - cx) / (shape.w / 2);
    const dy = (point.y - cy) / (shape.h / 2);
    return dx * dx + dy * dy <= 1;
  }
  return point.x >= shape.x && point.x <= shape.x + shape.w && point.y >= shape.y && point.y <= shape.y + shape.h;
}

function selectedFrame() {
  if (state.tool !== "select" || !state.selection) return null;
  if (state.selection.kind === "background") return state.doc.background || null;
  if (state.selection.kind !== "shape" || selectedShapeIds().length !== 1) return null;
  const shape = getShape(state.selection.id);
  if (!shape || shape.type === "legend") return null;
  return shape;
}

function hitBackground(point) {
  const background = state.doc.background;
  if (!background) return false;
  return point.x >= background.x && point.x <= background.x + background.w
    && point.y >= background.y && point.y <= background.y + background.h;
}

function hitHandle(point) {
  const frame = selectedFrame();
  if (!frame) return null;
  const reach = 8 / state.view.scale;
  const corners = [
    ["nw", frame.x, frame.y],
    ["ne", frame.x + frame.w, frame.y],
    ["se", frame.x + frame.w, frame.y + frame.h],
    ["sw", frame.x, frame.y + frame.h],
  ];
  for (const [name, x, y] of corners) {
    if (Math.abs(point.x - x) <= reach && Math.abs(point.y - y) <= reach) return name;
  }
  return null;
}

function nearestPort(shape, point) {
  const ports = shapePorts(shape);
  if (!ports.length) return null;
  let best = ports[0];
  let bestDistance = Infinity;
  for (const port of ports) {
    const center = portPoint(shape, port);
    const distance = Math.hypot(point.x - center.x, point.y - center.y);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = port;
    }
  }
  return best;
}

function hitPort(point, options = {}) {
  const reach = 10 / state.view.scale;
  for (let index = state.doc.shapes.length - 1; index >= 0; index -= 1) {
    const shape = state.doc.shapes[index];
    if (shape.type === "lane") continue;
    if (options.excludeId && shape.id === options.excludeId) continue;
    const allowed = options.ignoreVisibility || state.tool === "connect" || portsVisible(shape) || hitShapeBody(shape, point);
    if (!allowed) continue;
    for (const port of shapePorts(shape)) {
      const center = portPoint(shape, port);
      if (Math.hypot(point.x - center.x, point.y - center.y) <= reach) {
        return { id: shape.id, port };
      }
    }
  }
  return null;
}

function portTarget(point, excludeId) {
  const direct = hitPort(point, { excludeId, ignoreVisibility: true });
  if (direct) return direct;
  const shape = hitShape(point);
  if (!shape || shape.id === excludeId || shape.type === "lane") return null;
  const port = nearestPort(shape, point);
  if (!port) return null;
  return { id: shape.id, port };
}

function hitShape(point) {
  for (let pass = 0; pass < 2; pass += 1) {
    for (let index = state.doc.shapes.length - 1; index >= 0; index -= 1) {
      const shape = state.doc.shapes[index];
      const lane = shape.type === "lane";
      if (pass === 0 ? lane : !lane) continue;
      if (hitShapeBody(shape, point)) return shape;
    }
  }
  return null;
}

function hitConnector(point) {
  const reach = 8 / state.view.scale;
  for (let index = state.doc.connectors.length - 1; index >= 0; index -= 1) {
    const connector = state.doc.connectors[index];
    const points = connectorPoints(connector);
    if (!points) continue;
    for (let step = 1; step < points.length; step += 1) {
      if (distanceToSegment(point, points[step - 1], points[step]) <= reach) return connector;
    }
  }
  return null;
}

function hitConnectorHandle(point) {
  const connector = selectedConnector();
  if (!connector || state.tool !== "select") return null;
  const reach = 10 / state.view.scale;
  let best = null;
  let bestDistance = reach;
  for (const handle of connectorHandles(connector)) {
    if (handle.kind === "bend") continue;
    const distance = Math.hypot(point.x - handle.x, point.y - handle.y);
    if (distance <= bestDistance) {
      best = handle;
      bestDistance = distance;
    }
  }
  if (best) return best;
  for (const handle of connectorHandles(connector)) {
    if (handle.kind !== "bend") continue;
    const distance = Math.hypot(point.x - handle.x, point.y - handle.y);
    if (distance <= reach) return handle;
  }
  return null;
}

function segmentHorizontal(a, b) {
  return Math.abs(a.y - b.y) <= Math.abs(a.x - b.x);
}

function nearestSegmentIndex(points, point) {
  let best = 0;
  let bestDistance = Infinity;
  if (!points || points.length < 2) return 0;
  for (let index = 1; index < points.length; index += 1) {
    const distance = distanceToSegment(point, points[index - 1], points[index]);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = index - 1;
    }
  }
  return best;
}

function slideRoute(basePoints, segmentIndex, point) {
  const pts = cleanupRoute(basePoints || []);
  if (pts.length < 2) return pts;
  let index = segmentIndex;
  if (!Number.isInteger(index) || index < 0 || index >= pts.length - 1) index = nearestSegmentIndex(pts, point);
  const a = pts[index];
  const b = pts[index + 1];
  const horizontal = segmentHorizontal(a, b);
  const atEnd = index === 0 || index === pts.length - 2;
  if (atEnd) {
    if (horizontal) {
      const y = maybeSnap(point.y);
      if (Math.abs(y - a.y) < 1) return cleanupRoute(pts);
      return cleanupRoute([
        ...pts.slice(0, index + 1),
        { x: a.x, y },
        { x: b.x, y },
        ...pts.slice(index + 1),
      ]);
    }
    const x = maybeSnap(point.x);
    if (Math.abs(x - a.x) < 1) return cleanupRoute(pts);
    return cleanupRoute([
      ...pts.slice(0, index + 1),
      { x, y: a.y },
      { x, y: b.y },
      ...pts.slice(index + 1),
    ]);
  }
  if (horizontal) {
    const y = maybeSnap(point.y);
    pts[index] = { x: a.x, y };
    pts[index + 1] = { x: b.x, y };
  } else {
    const x = maybeSnap(point.x);
    pts[index] = { x, y: a.y };
    pts[index + 1] = { x, y: b.y };
  }
  return cleanupRoute(pts);
}

function elbowsFromRoute(points) {
  if (!points || points.length < 3) return [];
  return sanitizeElbows(points.slice(1, -1));
}

function applySegmentDrag(connector, gesture, point) {
  const next = slideRoute(gesture.basePoints, gesture.segment, point);
  const elbows = elbowsFromRoute(next);
  delete connector.bend;
  if (elbows.length) connector.elbows = elbows;
  else delete connector.elbows;
}

function routeIsAutomatic(connector) {
  const savedElbows = connector.elbows;
  const savedBend = connector.bend;
  delete connector.elbows;
  delete connector.bend;
  const auto = connectorPoints(connector);
  if (savedElbows) connector.elbows = savedElbows;
  else delete connector.elbows;
  if (savedBend) connector.bend = savedBend;
  else delete connector.bend;
  const current = connectorPoints(connector);
  if (!auto || !current || auto.length !== current.length) return false;
  return auto.every((point, index) => Math.hypot(point.x - current[index].x, point.y - current[index].y) < 1.5);
}

function bendGesture(connector, world, event, segment) {
  const points = (connectorPoints(connector) || []).map((item) => ({ x: item.x, y: item.y }));
  let index = segment;
  if (!Number.isInteger(index)) index = nearestSegmentIndex(points, world);
  return {
    type: "bend",
    id: connector.id,
    segment: index,
    basePoints: points,
    pointer: { x: event.clientX, y: event.clientY },
    pointerId: event.pointerId,
    before: serialize(),
    armed: false,
  };
}

function movingBendOrigins(ids) {
  const set = ids instanceof Set ? ids : new Set(ids);
  const origins = {};
  for (const connector of state.doc.connectors) {
    const bend = bendOf(connector);
    const elbows = elbowsOf(connector);
    if (!bend && !elbows.length) continue;
    if (!set.has(connector.fromId) || !set.has(connector.toId)) continue;
    origins[connector.id] = {
      bend,
      elbows: elbows.map((point) => ({ x: point.x, y: point.y })),
    };
  }
  return origins;
}

function applyBendShift(shapeOrigins, bendOrigins) {
  for (const [id, origin] of Object.entries(bendOrigins || {})) {
    const connector = getConnector(id);
    if (!connector) continue;
    const from = getShape(connector.fromId);
    const fromOrigin = shapeOrigins[connector.fromId];
    if (!from || !fromOrigin) continue;
    const dx = from.x - fromOrigin.x;
    const dy = from.y - fromOrigin.y;
    if (origin.bend) {
      if (origin.bend.axis === "h") connector.bend = { axis: "h", y: origin.bend.y + dy };
      else connector.bend = { axis: "v", x: origin.bend.x + dx };
    }
    if (origin.elbows && origin.elbows.length) {
      connector.elbows = origin.elbows.map((point) => ({ x: point.x + dx, y: point.y + dy }));
    }
  }
}

function cursorFor(point) {
  if (state.spaceDown) return "grab";
  if (state.format && state.format.armed && state.tool === "select") return "copy";
  if (state.gesture && state.gesture.type === "no-side") return "grabbing";
  if (state.tool === "connect" || (state.gesture && state.gesture.type === "connect")) return "crosshair";
  if (state.gesture && state.gesture.type === "rewire") return "crosshair";
  const wireHandle = hitConnectorHandle(point);
  if (wireHandle) return wireHandle.kind === "bend" ? (wireHandle.axis === "v" ? "ew-resize" : "ns-resize") : "crosshair";
  const handle = hitHandle(point);
  if (handle === "nw" || handle === "se") return "nwse-resize";
  if (handle === "ne" || handle === "sw") return "nesw-resize";
  if (state.tool === "select" && hitNoCaption(point)) return "grab";
  if (hitPort(point)) return "crosshair";
  if (state.tool === "select" && (hitShape(point) || hitBackground(point))) return "move";
  if (state.tool === "connect" || state.tool === "bus") return "crosshair";
  return "default";
}

function setTool(tool) {
  state.tool = tool;
  if (tool !== "select" && state.format) state.format.armed = false;
  wrap.style.cursor = tool === "connect" || tool === "bus" ? "crosshair" : "";
  render();
}

function addShape(master, world) {
  const before = serialize();
  const shape = {
    id: uid(),
    type: master.type,
    x: maybeSnap(world.x - master.w / 2),
    y: maybeSnap(world.y - master.h / 2),
    w: master.w,
    h: master.h,
    text: master.text,
  };
  if (master.symbol) {
    const symbol = sanitizeSymbol(master.symbol);
    if (symbol) shape.symbol = symbol;
  }
  state.doc.shapes.push(shape);
  wireDroppedShape(shape, world);
  selectShapes([shape.id]);
  commitChange(before);
  hideConfirm();
  render();
}

function resizeShape(shape, corner, point) {
  const right = shape.origin.x + shape.origin.w;
  const bottom = shape.origin.y + shape.origin.h;
  let x = shape.origin.x;
  let y = shape.origin.y;
  let edgeX = right;
  let edgeY = bottom;
  if (corner.includes("e")) edgeX = maybeSnap(point.x);
  if (corner.includes("s")) edgeY = maybeSnap(point.y);
  if (corner.includes("w")) x = maybeSnap(point.x);
  if (corner.includes("n")) y = maybeSnap(point.y);
  if (shape.type === "bus") {
    y = shape.origin.y;
    edgeY = bottom;
  }
  const min = shape.type === "lane" ? laneMin(shape) : { w: MIN_SIZE, h: MIN_SIZE };
  if (edgeX - x < min.w) {
    if (corner.includes("w")) x = edgeX - min.w;
    else edgeX = x + min.w;
  }
  if (edgeY - y < min.h) {
    if (corner.includes("n")) y = edgeY - min.h;
    else edgeY = y + min.h;
  }
  shape.x = x;
  shape.y = y;
  shape.w = edgeX - x;
  shape.h = edgeY - y;
}

function deleteSelection() {
  if (!state.selection) return;
  closeEditor(true);
  if (state.selection.kind === "background") {
    const before = serialize();
    state.doc.background = null;
    state.selection = null;
    commitChange(before);
    render();
    setStatus(ui("background-removed"));
    return;
  }
  const before = serialize();
  if (state.selection.kind === "shape") {
    const ids = new Set(selectedShapeIds());
    state.doc.shapes = state.doc.shapes.filter((shape) => !ids.has(shape.id));
    state.doc.connectors = state.doc.connectors.filter((connector) => !ids.has(connector.fromId) && !ids.has(connector.toId));
  } else {
    const id = state.selection.id;
    state.doc.connectors = state.doc.connectors.filter((connector) => connector.id !== id);
  }
  state.selection = null;
  commitChange(before);
  render();
}

const ARRANGE_X = 100;
const ARRANGE_Y = 100;
const ARRANGE_ORIGIN = 40;

function snapAtLeast(value, min) {
  let next = snap(Math.max(value, min));
  if (next < min - 0.01) next += GRID;
  return next;
}

function shapeCenter(shape) {
  return { x: shape.x + shape.w / 2, y: shape.y + shape.h / 2 };
}

function portBias(connector, byId) {
  const source = byId.get(connector.fromId);
  if (!source || source.type !== "decision") return 0;
  const side = noSideOf(source);
  if (connector.fromPort === "bottom") return -0.45;
  if (connector.fromPort === side) return side === "left" ? -0.45 : 0.45;
  if (connector.fromPort === "left") return -0.25;
  if (connector.fromPort === "right") return 0.25;
  return 0;
}

function portSort(port) {
  if (port === "bottom") return 0;
  if (port === "left") return 1;
  if (port === "top") return 2;
  if (port === "right") return 3;
  return 4;
}

function linkedConnectors(doc) {
  const ids = new Set(doc.shapes.map((shape) => shape.id));
  return doc.connectors.filter((connector) =>
    connector.fromId !== connector.toId && ids.has(connector.fromId) && ids.has(connector.toId));
}

function connectedGroups(doc, connectors) {
  const byId = new Map(doc.shapes.map((shape) => [shape.id, shape]));
  const neighbors = new Map(doc.shapes.map((shape) => [shape.id, new Set()]));
  for (const connector of connectors) {
    neighbors.get(connector.fromId).add(connector.toId);
    neighbors.get(connector.toId).add(connector.fromId);
  }
  const seen = new Set();
  const flows = [];
  const loose = [];
  const ordered = [...doc.shapes].sort((a, b) => a.y - b.y || a.x - b.x);
  for (const start of ordered) {
    if (seen.has(start.id)) continue;
    const group = [];
    const stack = [start.id];
    seen.add(start.id);
    while (stack.length) {
      const id = stack.pop();
      group.push(byId.get(id));
      for (const next of neighbors.get(id)) {
        if (seen.has(next)) continue;
        seen.add(next);
        stack.push(next);
      }
    }
    const ids = new Set(group.map((shape) => shape.id));
    const linked = connectors.some((connector) => ids.has(connector.fromId));
    if (linked) flows.push(group);
    else loose.push(group[0]);
  }
  return { flows, loose };
}

function layoutComponent(group, connectors, originX, originY) {
  const byId = new Map(group.map((shape) => [shape.id, shape]));
  const ids = new Set(byId.keys());
  const outgoing = new Map([...ids].map((id) => [id, []]));
  const incoming = new Map([...ids].map((id) => [id, []]));
  for (const connector of connectors) {
    if (!ids.has(connector.fromId) || !ids.has(connector.toId)) continue;
    outgoing.get(connector.fromId).push(connector);
    incoming.get(connector.toId).push(connector);
  }
  for (const edges of outgoing.values()) edges.sort((a, b) => portSort(a.fromPort) - portSort(b.fromPort));

  const color = new Map([...ids].map((id) => [id, 0]));
  const forward = [];
  const roots = [...ids].filter((id) => incoming.get(id).length === 0);
  const startIds = roots.length
    ? roots
    : [[...ids].sort((a, b) => byId.get(a).y - byId.get(b).y || byId.get(a).x - byId.get(b).x)[0]];
  startIds.sort((a, b) => byId.get(a).x - byId.get(b).x || byId.get(a).y - byId.get(b).y);

  function walk(id) {
    color.set(id, 1);
    for (const connector of outgoing.get(id)) {
      const next = connector.toId;
      if (color.get(next) === 1) continue;
      forward.push(connector);
      if (color.get(next) === 0) walk(next);
    }
    color.set(id, 2);
  }
  for (const id of startIds) if (color.get(id) === 0) walk(id);
  for (const id of ids) if (color.get(id) === 0) walk(id);

  const forwardOut = new Map([...ids].map((id) => [id, []]));
  const forwardIn = new Map([...ids].map((id) => [id, []]));
  for (const connector of forward) {
    forwardOut.get(connector.fromId).push(connector);
    forwardIn.get(connector.toId).push(connector);
  }

  const rank = new Map([...ids].map((id) => [id, 0]));
  const seen = new Set();
  const topo = [];
  function visit(id) {
    if (seen.has(id)) return;
    seen.add(id);
    for (const connector of forwardOut.get(id)) visit(connector.toId);
    topo.push(id);
  }
  for (const id of startIds) visit(id);
  for (const id of ids) visit(id);
  for (const id of topo.reverse()) {
    for (const connector of forwardOut.get(id)) {
      rank.set(connector.toId, Math.max(rank.get(connector.toId), rank.get(id) + 1));
    }
  }

  const layerCount = Math.max(...rank.values()) + 1;
  const layers = Array.from({ length: layerCount }, () => []);
  for (const shape of group) layers[rank.get(shape.id)].push(shape);
  for (const layer of layers) layer.sort((a, b) => a.x - b.x || a.y - b.y);

  function indexesOf() {
    const indexes = new Map();
    for (const layer of layers) layer.forEach((shape, index) => indexes.set(shape.id, index));
    return indexes;
  }

  function barycenter(shape, edges, indexes, bias) {
    if (!edges.length) return indexes.get(shape.id) ?? 0;
    let sum = 0;
    let count = 0;
    for (const connector of edges) {
      const otherId = connector.fromId === shape.id ? connector.toId : connector.fromId;
      const index = indexes.get(otherId);
      if (index == null) continue;
      sum += index + (bias ? portBias(connector, byId) : 0);
      count += 1;
    }
    return count ? sum / count : (indexes.get(shape.id) ?? 0);
  }

  function sharedDecisionOrder(a, b) {
    for (const left of forwardIn.get(a.id)) {
      if (byId.get(left.fromId)?.type !== "decision") continue;
      for (const right of forwardIn.get(b.id)) {
        if (left.fromId !== right.fromId) continue;
        const source = byId.get(left.fromId);
        if (noSideOf(source) === "left") {
          const order = (port) => (port === "left" ? 0 : port === "bottom" ? 1 : port === "top" ? 2 : port === "right" ? 3 : 4);
          return order(left.fromPort) - order(right.fromPort);
        }
        return portSort(left.fromPort) - portSort(right.fromPort);
      }
    }
    return 0;
  }

  for (let pass = 0; pass < 4; pass += 1) {
    for (let row = 1; row < layers.length; row += 1) {
      const indexes = indexesOf();
      layers[row].sort((a, b) => {
        const decision = sharedDecisionOrder(a, b);
        if (decision) return decision;
        return barycenter(a, forwardIn.get(a.id), indexes, true) - barycenter(b, forwardIn.get(b.id), indexes, true);
      });
    }
    for (let row = layers.length - 2; row >= 0; row -= 1) {
      const indexes = indexesOf();
      layers[row].sort((a, b) =>
        barycenter(a, forwardOut.get(a.id), indexes, false) - barycenter(b, forwardOut.get(b.id), indexes, false));
    }
  }

  let y = originY;
  for (const layer of layers) {
    const band = Math.max(...layer.map((shape) => shape.h));
    let x = originX;
    for (const shape of layer) {
      shape.x = x;
      shape.y = Math.max(y, snap(y + (band - shape.h) / 2));
      x += shape.w + ARRANGE_X;
    }
    y = snapAtLeast(y + band + ARRANGE_Y, y + band + ARRANGE_Y);
  }

  function separateLayer(layer) {
    layer.sort((a, b) => a.x - b.x || a.y - b.y);
    let next = originX;
    for (const shape of layer) {
      shape.x = snapAtLeast(shape.x, next);
      next = shape.x + shape.w + ARRANGE_X;
    }
  }

  function shiftToward(shape, others) {
    if (!others.length) return;
    const center = others.reduce((sum, other) => sum + shapeCenter(other).x, 0) / others.length;
    shape.x = center - shape.w / 2;
  }

  for (let pass = 0; pass < 4; pass += 1) {
    for (let row = layers.length - 1; row >= 0; row -= 1) {
      for (const shape of layers[row]) {
        shiftToward(shape, forwardOut.get(shape.id).map((connector) => byId.get(connector.toId)));
      }
      separateLayer(layers[row]);
    }
    for (let row = 1; row < layers.length; row += 1) {
      for (const shape of layers[row]) {
        const parents = forwardIn.get(shape.id).map((connector) => byId.get(connector.fromId));
        const sibling = parents.some((parent) =>
          forwardOut.get(parent.id).some((connector) => {
            const other = byId.get(connector.toId);
            return other && other !== shape && rank.get(other.id) === row;
          }));
        if (!sibling) shiftToward(shape, parents);
      }
      separateLayer(layers[row]);
    }
  }

  const shift = originX - Math.min(...group.map((shape) => shape.x));
  for (const shape of group) shape.x += shift;
  return Math.max(...group.map((shape) => shape.y + shape.h));
}

function packLoose(shapes, top, wrapAt) {
  const ordered = [...shapes].sort((a, b) => a.x - b.x || a.y - b.y);
  let x = ARRANGE_ORIGIN;
  let y = top;
  let rowHeight = 0;
  for (const shape of ordered) {
    if (x > ARRANGE_ORIGIN && x + shape.w > wrapAt) {
      y += rowHeight + ARRANGE_Y;
      x = ARRANGE_ORIGIN;
      rowHeight = 0;
    }
    shape.x = snapAtLeast(x, x);
    shape.y = snapAtLeast(y, y);
    x = shape.x + shape.w + ARRANGE_X;
    rowHeight = Math.max(rowHeight, shape.h);
  }
}

function resolveOverlaps(shapes) {
  for (let guard = 0; guard < 10; guard += 1) {
    let moved = false;
    const ordered = [...shapes].sort((a, b) => a.y - b.y || a.x - b.x);
    for (let i = 0; i < ordered.length; i += 1) {
      for (let j = i + 1; j < ordered.length; j += 1) {
        const a = ordered[i];
        const b = ordered[j];
        const overlapX = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
        const overlapY = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
        if (overlapX <= 0 || overlapY <= 0) continue;
        if (overlapX < overlapY) b.x = snapAtLeast(a.x + a.w + ARRANGE_X, a.x + a.w + ARRANGE_X);
        else b.y = snapAtLeast(a.y + a.h + ARRANGE_Y, a.y + a.h + ARRANGE_Y);
        moved = true;
      }
    }
    if (!moved) break;
  }
}

function retargetConnector(connector, byId) {
  const source = byId.get(connector.fromId);
  const target = byId.get(connector.toId);
  if (!source || !target) return;
  const from = shapeCenter(source);
  const to = shapeCenter(target);
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const keepExit = source.type === "decision" && (connector.fromPort === "bottom" || connector.fromPort === noSideOf(source));
  let fromPort = connector.fromPort;
  if (!keepExit) {
    if (Math.abs(dy) >= Math.abs(dx)) fromPort = dy >= 0 ? "bottom" : "top";
    else fromPort = dx >= 0 ? "right" : "left";
  }
  const opposite = { top: "bottom", bottom: "top", left: "right", right: "left" };
  let toPort = opposite[fromPort];
  if (Math.abs(dy) > 36 && Math.abs(dy) >= Math.abs(dx)) toPort = dy > 0 ? "top" : "bottom";
  else if ((fromPort === "right" && dx < 0) || (fromPort === "left" && dx > 0)) toPort = fromPort;
  connector.fromPort = fromPort;
  connector.toPort = toPort;
}

function layoutDiagram(doc) {
  const connectors = linkedConnectors(doc);
  const { flows, loose } = connectedGroups(doc, connectors);
  let cursorY = ARRANGE_ORIGIN;
  let right = ARRANGE_ORIGIN;
  for (const group of flows) {
    cursorY = snapAtLeast(layoutComponent(group, connectors, ARRANGE_ORIGIN, cursorY) + ARRANGE_Y, cursorY + ARRANGE_Y);
    for (const shape of group) right = Math.max(right, shape.x + shape.w);
  }
  if (loose.length) packLoose(loose, cursorY, Math.max(right, 760));
  resolveOverlaps(doc.shapes);
  const byId = new Map(doc.shapes.map((shape) => [shape.id, shape]));
  for (const connector of connectors) retargetConnector(connector, byId);
}

function positionLegend(shape, body) {
  const right = Math.max(...body.map((item) => item.x + item.w));
  const bottom = Math.max(...body.map((item) => item.y + item.h));
  const left = Math.min(...body.map((item) => item.x));
  let x = snap(right - shape.w);
  if (x < left) x = snap(right + GRID);
  shape.x = x;
  shape.y = snap(bottom + GRID * 2);
}

function addLegend() {
  if (state.gesture) return;
  if (state.editor) closeEditor(true);
  const body = state.doc.shapes.filter((shape) => shape.type !== "legend");
  const masters = usedLegendMasters(body);
  if (!masters.length) {
    setStatus(ui("nothing-to-list"));
    return;
  }
  const before = serialize();
  const oldIds = new Set(state.doc.shapes.filter((shape) => shape.type === "legend").map((shape) => shape.id));
  state.doc.shapes = body;
  state.doc.connectors = state.doc.connectors.filter((connector) => !oldIds.has(connector.fromId) && !oldIds.has(connector.toId));
  const layout = legendLayout(masters);
  const shape = {
    id: uid(),
    type: "legend",
    x: 0,
    y: 0,
    w: layout.w,
    h: layout.h,
    text: masters.map((master) => master.type).join("\n"),
  };
  positionLegend(shape, body);
  state.doc.shapes.push(shape);
  state.selection = { kind: "shape", id: shape.id };
  commitChange(before);
  render();
  setStatus(masters.length === 1 ? ui("legend-one") : ui("legend-many", { n: masters.length }));
}

function arrangeDiagram() {
  if (state.gesture) return;
  if (state.editor) closeEditor(true);
  const legends = state.doc.shapes.filter((shape) => shape.type === "legend");
  const lanes = state.doc.shapes.filter((shape) => shape.type === "lane");
  const body = state.doc.shapes.filter((shape) => shape.type !== "legend" && shape.type !== "lane");
  if (!body.length) {
    setStatus(ui("nothing-to-arrange"));
    return;
  }
  const before = serialize();
  for (const connector of state.doc.connectors) {
    delete connector.bend;
    delete connector.elbows;
  }
  state.doc.shapes = body;
  layoutDiagram(state.doc);
  for (const lane of lanes) state.doc.shapes.unshift(lane);
  for (const legend of legends) state.doc.shapes.push(legend);
  if (legends[0]) positionLegend(legends[0], body);
  commitChange(before);
  fitView();
  setStatus(ui("arranged"));
}

function addLane(axis) {
  const column = axis === "column";
  const before = serialize();
  const same = state.doc.shapes.filter((shape) => shape.type === "lane" && laneAxis(shape) === (column ? "column" : "row"));
  const other = state.doc.shapes.filter((shape) => shape.type === "lane" && laneAxis(shape) !== (column ? "column" : "row"));
  let x = 40;
  let y = 40;
  let w = column ? 220 : 760;
  let h = column ? 520 : 180;
  if (same.length) {
    if (column) {
      const right = same.reduce((best, shape) => (shape.x + shape.w > best.x + best.w ? shape : best));
      x = right.x + right.w;
      y = Math.min(...same.map((shape) => shape.y));
      w = right.w;
      h = Math.max(...same.map((shape) => shape.y + shape.h)) - y;
    } else {
      const bottom = same.reduce((best, shape) => (shape.y + shape.h > best.y + best.h ? shape : best));
      x = Math.min(...same.map((shape) => shape.x));
      y = bottom.y + bottom.h;
      w = Math.max(...same.map((shape) => shape.x + shape.w)) - x;
      h = bottom.h;
    }
  } else if (other.length) {
    const left = Math.min(...other.map((shape) => shape.x));
    const top = Math.min(...other.map((shape) => shape.y));
    const right = Math.max(...other.map((shape) => shape.x + shape.w));
    const bottom = Math.max(...other.map((shape) => shape.y + shape.h));
    if (column) {
      x = right;
      y = top;
      h = bottom - top;
    } else {
      x = left;
      y = bottom;
      w = right - left;
    }
  }
  const shape = {
    id: uid(),
    type: "lane",
    x,
    y,
    w,
    h,
    text: ui(column ? "column-name" : "lane-name", { n: same.length + 1 }),
    axis: column ? "column" : "row",
  };
  state.doc.shapes.unshift(shape);
  selectShapes([shape.id]);
  commitChange(before);
  hideConfirm();
  setStatus(ui(column ? "lane-added-column" : "lane-added-row"));
  render();
}

function fitView() {
  if (state.editor) closeEditor(true);
  if (!state.doc.shapes.length) return;
  const bounds = contentBounds();
  const rect = svg.getBoundingClientRect();
  if (rect.width < 40 || rect.height < 40) {
    render();
    return;
  }
  const margin = 36;
  const scale = Math.min(1, Math.max(0.25, Math.min(
    (rect.width - margin * 2) / bounds.w,
    (rect.height - margin * 2) / bounds.h,
  )));
  state.view.scale = scale;
  state.view.x = (rect.width - bounds.w * scale) / 2 - bounds.x * scale;
  state.view.y = (rect.height - bounds.h * scale) / 2 - bounds.y * scale;
  render();
}

function setSnap(on, announce) {
  state.snap = Boolean(on);
  const button = document.getElementById("snap");
  if (button) button.setAttribute("aria-pressed", state.snap ? "true" : "false");
  try {
    localStorage.setItem("misio-snap", state.snap ? "on" : "off");
  } catch (error) {
    // The button still shows the choice if storage is blocked.
  }
  if (announce) setStatus(ui(state.snap ? "snap-on" : "snap-off"));
}

function nudge(dx, dy) {
  if (state.selection && state.selection.kind === "background" && state.doc.background) {
    const before = serialize();
    state.doc.background.x = maybeSnap(state.doc.background.x + dx);
    state.doc.background.y = maybeSnap(state.doc.background.y + dy);
    commitChange(before);
    render();
    return;
  }
  const ids = new Set(selectedShapeIds());
  if (!ids.size) return;
  for (const id of [...ids]) {
    const shape = getShape(id);
    if (!shape || shape.type !== "lane") continue;
    for (const inner of shapesInsideLane(shape)) ids.add(inner.id);
  }
  const origins = {};
  for (const id of ids) {
    const shape = getShape(id);
    origins[id] = { x: shape.x, y: shape.y };
  }
  const bendOrigins = movingBendOrigins(ids);
  const before = serialize();
  for (const id of ids) {
    const shape = getShape(id);
    shape.x = maybeSnap(shape.x + dx);
    shape.y = maybeSnap(shape.y + dy);
  }
  applyBendShift(origins, bendOrigins);
  commitChange(before);
  render();
}

function zoomAt(clientX, clientY, nextScale) {
  const world = clientToWorld(clientX, clientY);
  const scale = Math.min(3, Math.max(0.25, nextScale));
  const rect = svg.getBoundingClientRect();
  state.view.scale = scale;
  state.view.x = clientX - rect.left - world.x * scale;
  state.view.y = clientY - rect.top - world.y * scale;
  render();
}

function viewCenter() {
  const rect = svg.getBoundingClientRect();
  return clientToWorld(rect.left + rect.width / 2, rect.top + rect.height / 2);
}

function positionEditor() {
  const editing = state.editor;
  if (!editing) return;
  if (editing.kind === "shape") {
    const shape = getShape(editing.id);
    if (!shape) {
      closeEditor(false);
      return;
    }
    const origin = worldToWrap({ x: shape.x, y: shape.y });
    if (shape.type === "lane") {
      const head = laneHead(shape);
      const column = laneAxis(shape) === "column";
      const width = Math.max(48, (column ? shape.w : head) * state.view.scale - 12);
      const height = Math.max(28, Math.min((column ? head : shape.h) * state.view.scale - 8, 80));
      textarea.style.left = `${origin.x + 6}px`;
      textarea.style.top = column
        ? `${origin.y + 4}px`
        : `${origin.y + (shape.h * state.view.scale - height) / 2}px`;
      textarea.style.width = `${width}px`;
      textarea.style.height = `${height}px`;
      return;
    }
    const width = Math.max(48, shape.w * state.view.scale - 16);
    const height = Math.max(28, Math.min(shape.h * state.view.scale - 8, 80));
    textarea.style.left = `${origin.x + 8 * state.view.scale}px`;
    textarea.style.top = `${origin.y + (shape.h * state.view.scale - height) / 2}px`;
    textarea.style.width = `${width}px`;
    textarea.style.height = `${height}px`;
  } else {
    const connector = getConnector(editing.id);
    const points = connector && connectorPoints(connector);
    if (!points) {
      closeEditor(false);
      return;
    }
    const point = worldToWrap(midpoint(points));
    textarea.style.left = `${point.x - 70}px`;
    textarea.style.top = `${point.y - 16}px`;
    textarea.style.width = "140px";
    textarea.style.height = "32px";
  }
}

function closeEditor(commit) {
  const editing = state.editor;
  if (!editing) return;
  state.editor = null;
  const value = textarea.value.slice(0, 1000);
  textarea.hidden = true;
  if (!commit || value === editing.original) {
    render();
    return;
  }
  const before = serialize();
  const item = editing.kind === "shape" ? getShape(editing.id) : getConnector(editing.id);
  if (item) item.text = value;
  commitChange(before);
  render();
}

function openEditor(kind, id) {
  if (state.editor) closeEditor(true);
  const item = kind === "shape" ? getShape(id) : getConnector(id);
  if (!item || (kind === "shape" && item.type === "legend")) return;
  state.selection = { kind, id };
  state.editor = { kind, id, original: item.text };
  textarea.value = item.text;
  textarea.hidden = false;
  render();
  textarea.focus();
  textarea.select();
}

function hideConfirm() {
  confirmBar.hidden = true;
}

function clearDoc() {
  const before = serialize();
  installPages([blankPage(1)], 0);
  state.fileName = "";
  closeEditor(false);
  commitChange(before);
  hideConfirm();
  render();
}

function sanitizeShape(raw) {
  if (!raw || typeof raw.type !== "string") return null;
  const custom = isCustomType(raw.type);
  if (!custom && !TYPES.has(raw.type)) return null;
  const symbol = custom ? sanitizeSymbol(raw.symbol) : null;
  if (custom && !symbol) return null;
  const master = MASTERS.find((item) => item.type === raw.type);
  if (!custom && !master && raw.type !== "legend" && raw.type !== "lane") return null;
  const shape = {
    id: raw.id == null || raw.id === "" ? uid() : String(raw.id),
    type: raw.type,
    x: Number(raw.x),
    y: Number(raw.y),
    w: Number(raw.w),
    h: Number(raw.h),
    text: String(raw.text ?? "").slice(0, raw.type === "legend" ? 8000 : 1000),
  };
  if (![shape.x, shape.y, shape.w, shape.h].every(Number.isFinite)) return null;
  if (shape.w < MIN_SIZE) {
    shape.x -= (MIN_SIZE - shape.w) / 2;
    shape.w = MIN_SIZE;
  }
  if (shape.h < MIN_SIZE) {
    shape.y -= (MIN_SIZE - shape.h) / 2;
    shape.h = MIN_SIZE;
  }
  if (shape.type === "text" && raw.bare) shape.bare = true;
  if (shapeAngle(raw)) shape.rotation = shapeAngle(raw);
  if (symbol) shape.symbol = symbol;
  if (shape.type === "lane") {
    shape.axis = raw.axis === "column" ? "column" : "row";
    const color = laneHex(raw.color);
    if (color) shape.color = color;
    const min = laneMin(shape);
    shape.w = Math.max(min.w, shape.w);
    shape.h = Math.max(min.h, shape.h);
  } else {
    const fill = laneHex(raw.fill);
    const line = laneHex(raw.line);
    const ink = laneHex(raw.ink);
    if (fill) shape.fill = fill;
    if (line) shape.line = line;
    if (ink) shape.ink = ink;
    if (raw.noFill) shape.noFill = true;
    if (raw.noLine) shape.noLine = true;
    if (raw.dashed) shape.dashed = true;
    const weight = Number(raw.weight);
    if (Number.isFinite(weight) && weight >= 0.75 && weight <= 8 && Math.abs(weight - 1.5) > 0.2) {
      shape.weight = Math.round(weight * 10) / 10;
    }
    copyTextLayout(shape, raw);
    copyPicture(shape, raw);
  }
  bumpId(shape.id);
  return shape;
}

function sanitizeConnector(raw, ids) {
  if (!raw) return null;
  const connector = {
    id: raw.id == null || raw.id === "" ? uid() : String(raw.id),
    fromId: String(raw.fromId ?? ""),
    fromPort: raw.fromPort,
    toId: String(raw.toId ?? ""),
    toPort: raw.toPort,
    text: String(raw.text ?? "").slice(0, 1000),
  };
  if (knownEnds(raw.ends)) connector.ends = raw.ends;
  const color = laneHex(raw.color);
  if (color && color !== CONNECTOR_INK) connector.color = color;
  const ink = laneHex(raw.ink);
  if (ink && ink !== CONNECTOR_INK) connector.ink = ink;
  if (raw.dashed) connector.dashed = true;
  copyWeight(connector, raw);
  const elbows = sanitizeElbows(raw.elbows);
  if (elbows.length) connector.elbows = elbows;
  else {
    const bend = sanitizeBend(raw.bend);
    if (bend) connector.bend = bend;
  }
  if (!ids.has(connector.fromId) || !ids.has(connector.toId)) return null;
  if (connector.fromId === connector.toId) return null;
  if (!knownPort(connector.fromPort) || !knownPort(connector.toPort)) return null;
  bumpId(connector.id);
  return connector;
}

function pageFromRaw(raw, index) {
  const shapes = [];
  const seen = new Set();
  for (const item of (raw && raw.shapes) || []) {
    const shape = sanitizeShape(item);
    if (!shape) continue;
    if (seen.has(shape.id)) shape.id = uid();
    seen.add(shape.id);
    shapes.push(shape);
  }
  const ids = new Set(shapes.map((shape) => shape.id));
  const connectors = ((raw && raw.connectors) || []).map((connector) => sanitizeConnector(connector, ids)).filter(Boolean);
  return {
    name: pageTitle(raw && raw.name, index || 1),
    shapes,
    connectors,
    background: sanitizeBackground(raw && raw.background),
  };
}

function pagesFromFile(data) {
  if (!data || typeof data !== "object") return null;
  if (Array.isArray(data.pages) && data.pages.length) {
    return data.pages.map((page, index) => pageFromRaw(page, index + 1));
  }
  if (Array.isArray(data.shapes) && Array.isArray(data.connectors)) return [pageFromRaw(data, 1)];
  return null;
}

function openText(text) {
  let data;
  try {
    data = JSON.parse(String(text).replace(/^\uFEFF/, ""));
  } catch (error) {
    setStatus(ui("bad-file"));
    return false;
  }
  let pages;
  try {
    pages = pagesFromFile(data);
  } catch (error) {
    setStatus(ui("bad-file"));
    return false;
  }
  if (!pages) {
    setStatus(ui("bad-file"));
    return false;
  }
  closeEditor(false);
  const before = serialize();
  installPages(pages, Number.isInteger(data.page) ? data.page : 0);
  commitChange(before);
  state.savedSnapshot = serialize();
  persistDraft();
  hideConfirm();
  setStatus(ui("opened"));
  render();
  return true;
}

function rememberFileName(name) {
  const cleaned = String(name || "").replace(/^.*[\\/]/, "").trim();
  if (cleaned) state.fileName = cleaned;
}

function cleanFileStem(value) {
  return String(value || "").replace(/[<>:"/\\|?*\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 80);
}

function fileStem() {
  const named = String(state.fileName || "").replace(/^.*[\\/]/, "").trim();
  if (named) {
    const stem = cleanFileStem(named.replace(/\.[^.]+$/, ""));
    if (stem) return stem;
  }
  const page = String((state.doc && state.doc.name) || "").trim();
  const fallback = ui("page-name", { n: (state.page || 0) + 1 });
  if (page && page !== fallback) {
    const stem = cleanFileStem(page);
    if (stem) return stem;
  }
  const title = cleanFileStem(diagramTitle());
  if (title && title.toLowerCase() !== "misio") return title;
  return "misio";
}

function suggestedFileName(extension) {
  return `${fileStem()}.${extension}`;
}

function noteDownload(name, body, type) {
  const bytes = body instanceof Uint8Array ? body : null;
  lastDownload = { name, text: bytes ? "" : String(body), type, bytes };
}

function download(name, body, type) {
  noteDownload(name, body, type);
  const bytes = body instanceof Uint8Array ? body : null;
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([bytes || body], { type }));
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

async function pickSaveFile(name, type, description, extensions) {
  if (typeof window.showSaveFilePicker !== "function") return null;
  try {
    return await window.showSaveFilePicker({
      id: "misio-save",
      suggestedName: name,
      types: [{ description, accept: { [type]: extensions } }],
    });
  } catch (error) {
    if (error && error.name === "AbortError") return false;
    return null;
  }
}

async function writePickedFile(handle, body, type) {
  const bytes = body instanceof Uint8Array ? body : null;
  const writable = await handle.createWritable();
  await writable.write(new Blob([bytes || body], { type }));
  await writable.close();
  return handle.name || "";
}

async function saveToDisk(name, body, type, description, extensions) {
  const handle = await pickSaveFile(name, type, description, extensions);
  if (handle === false) return "";
  if (!handle) {
    download(name, body, type);
    return name;
  }
  const saved = await writePickedFile(handle, body, type);
  noteDownload(saved || name, body, type);
  return saved || name;
}

function nearestPortName(shape, x, y, toward) {
  let best = shapePorts(shape)[0] || "bottom";
  let bestScore = Infinity;
  const cx = shape.x + shape.w / 2;
  const cy = shape.y + shape.h / 2;
  const vx = toward ? toward.x - cx : 0;
  const vy = toward ? toward.y - cy : 0;
  const span = Math.hypot(vx, vy) || 1;
  for (const port of shapePorts(shape)) {
    const point = portPoint(shape, port);
    let score = Math.hypot(point.x - x, point.y - y);
    if (toward) {
      const [dx, dy] = portVectorOf(shape, port);
      score -= ((dx * vx + dy * vy) / span) * Math.min(shape.w, shape.h) * 0.45;
    }
    if (score < bestScore) {
      best = port;
      bestScore = score;
    }
  }
  return best;
}

function shapeNearPoint(shapes, x, y, limit) {
  let best = null;
  let bestDistance = limit == null ? 260 : limit;
  for (const shape of shapes) {
    if (shape.type === "text") continue;
    const nearX = Math.max(shape.x, Math.min(x, shape.x + shape.w));
    const nearY = Math.max(shape.y, Math.min(y, shape.y + shape.h));
    const distance = Math.hypot(x - nearX, y - nearY);
    if (distance < bestDistance) {
      best = shape;
      bestDistance = distance;
    }
  }
  return best;
}

function paintSymbolPhoto(context, shape, scale) {
  const photo = shape.symbol && shape.symbol.image;
  if (!photo || !photo.href) return Promise.resolve();
  return new Promise((resolve) => {
    const picture = new Image();
    picture.onload = () => {
      const local = contentShape({ x: photo.x, y: photo.y, w: photo.w, h: photo.h, rotation: photo.rotation || 0 });
      const origin = customIconPoint(shape, local.x, local.y);
      const far = customIconPoint(shape, local.x + local.w, local.y + local.h);
      const crop = imageCropOf(photo);
      context.save();
      if (local.turn) {
        const center = customIconPoint(shape, photo.x + photo.w / 2, photo.y + photo.h / 2);
        context.translate(center.x * scale, center.y * scale);
        context.rotate((local.turn * Math.PI) / 180);
        context.translate(-center.x * scale, -center.y * scale);
      }
      context.drawImage(
        picture,
        crop.x * picture.width,
        crop.y * picture.height,
        Math.max(1, crop.w * picture.width),
        Math.max(1, crop.h * picture.height),
        origin.x * scale,
        origin.y * scale,
        Math.max(1, (far.x - origin.x) * scale),
        Math.max(1, (far.y - origin.y) * scale),
      );
      context.restore();
      resolve();
    };
    picture.onerror = () => resolve();
    picture.src = photo.href;
  });
}

function rasterShape(shape) {
  const width = Math.max(1, Math.ceil(shape.w));
  const height = Math.max(1, Math.ceil(shape.h));
  const svgNode = document.createElementNS(SVGNS, "svg");
  svgNode.setAttribute("xmlns", SVGNS);
  svgNode.setAttribute("width", width);
  svgNode.setAttribute("height", height);
  svgNode.setAttribute("viewBox", `0 0 ${width} ${height}`);
  const local = { ...shape, x: 0, y: 0, w: width, h: height };
  plainDraw = true;
  try {
    drawShapeBody(svgNode, local);
  } finally {
    plainDraw = false;
  }
  const markup = new XMLSerializer().serializeToString(svgNode);
  const url = URL.createObjectURL(new Blob([markup], { type: "image/svg+xml" }));
  return new Promise((resolve) => {
    const image = new Image();
    image.onload = async () => {
      const scale = 2;
      const canvas = document.createElement("canvas");
      canvas.width = width * scale;
      canvas.height = height * scale;
      const context = canvas.getContext("2d");
      context.fillStyle = "#fffcf7";
      context.fillRect(0, 0, canvas.width, canvas.height);
      await paintSymbolPhoto(context, local, scale);
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      canvas.toBlob(async (blob) => {
        if (!blob) {
          resolve(null);
          return;
        }
        resolve(new Uint8Array(await blob.arrayBuffer()));
      }, "image/png");
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(null);
    };
    image.src = url;
  });
}

function foreignPage(result) {
  const shapes = (result.shapes || []).map((raw) => {
    const shape = {
      id: String(raw.id),
      type: TYPES.has(raw.type) ? raw.type : "process",
      x: raw.x,
      y: raw.y,
      w: raw.w,
      h: raw.h,
      text: raw.text || "",
    };
    if (shapeAngle(raw)) shape.rotation = shapeAngle(raw);
    if (shape.type === "text" && raw.bare && (shape.w < 24 || shape.h < 18)) {
      shape.bare = true;
      const wide = Math.min(280, Math.max(88, shape.text.length * 8));
      shape.x += shape.w / 2 - wide / 2;
      shape.y += shape.h / 2 - 16;
      shape.w = wide;
      shape.h = 32;
    } else if (shape.type === "text" && raw.bare) {
      shape.bare = true;
    }
    const minH = shape.type === "bus" ? 20 : MIN_SIZE;
    if (shape.w < MIN_SIZE) {
      shape.x -= (MIN_SIZE - shape.w) / 2;
      shape.w = MIN_SIZE;
    }
    if (shape.h < minH) {
      shape.y -= (minH - shape.h) / 2;
      shape.h = minH;
    }
    if (shape.type === "lane") {
      if (raw.fill && raw.fill !== "#e6eef6" && raw.fill !== "#fffcf7") shape.color = raw.fill;
    } else {
      const fill = laneHex(raw.fill);
      const line = laneHex(raw.line);
      const ink = laneHex(raw.ink);
      if (fill) shape.fill = fill;
      if (line) shape.line = line;
      if (ink) shape.ink = ink;
      if (raw.noFill) shape.noFill = true;
      if (raw.noLine) shape.noLine = true;
      if (raw.dashed) shape.dashed = true;
      const weight = Number(raw.weight);
      if (Number.isFinite(weight) && weight >= 0.75 && weight <= 8 && Math.abs(weight - 1.5) > 0.2) {
        shape.weight = Math.round(weight * 10) / 10;
      }
      copyTextLayout(shape, raw);
      copyPicture(shape, raw);
    }
    return shape;
  });
  const connectors = [];
  const joints = [];
  function jointAt(x, y) {
    const found = joints.find((joint) => Math.hypot(joint.cx - x, joint.cy - y) < 12);
    if (found) return found.shape;
    const joint = {
      id: "j" + (joints.length + 1),
      type: "onpage",
      x: x - MIN_SIZE / 2,
      y: y - MIN_SIZE / 2,
      w: MIN_SIZE,
      h: MIN_SIZE,
      text: "",
      fill: "#1c1915",
      line: "#1c1915",
    };
    shapes.push(joint);
    joints.push({ cx: x, cy: y, shape: joint });
    return joint;
  }
  for (const raw of result.connectors || []) {
    let from = shapes.find((shape) => shape.id === String(raw.fromId)) || null;
    let to = shapes.find((shape) => shape.id === String(raw.toId)) || null;
    const span = Math.hypot((raw.x2 || 0) - (raw.x1 || 0), (raw.y2 || 0) - (raw.y1 || 0));
    if (span < 8) continue;
    if (!from) from = shapeNearPoint(shapes, raw.x1, raw.y1, to ? 4000 : 260);
    if (!to) to = shapeNearPoint(shapes, raw.x2, raw.y2, from ? 4000 : 260);
    let madeJoint = false;
    if (from && to && from.id === to.id) {
      const at = (px, py) => Math.hypot(px - (from.x + from.w / 2), py - (from.y + from.h / 2));
      if (at(raw.x1, raw.y1) >= at(raw.x2, raw.y2)) from = jointAt(raw.x1, raw.y1);
      else to = jointAt(raw.x2, raw.y2);
      madeJoint = true;
    } else if (from && !to) {
      to = jointAt(raw.x2, raw.y2);
      madeJoint = true;
    } else if (to && !from) {
      from = jointAt(raw.x1, raw.y1);
      madeJoint = true;
    } else if (!from && !to) {
      from = jointAt(raw.x1, raw.y1);
      to = jointAt(raw.x2, raw.y2);
      madeJoint = true;
    }
    if (!from || !to || from.id === to.id) continue;
    const connector = {
      id: "c" + raw.id,
      fromId: from.id,
      fromPort: nearestPortName(from, raw.x1, raw.y1, { x: raw.x2, y: raw.y2 }),
      toId: to.id,
      toPort: nearestPortName(to, raw.x2, raw.y2, { x: raw.x1, y: raw.y1 }),
      text: raw.text || "",
    };
    if (raw.color && raw.color !== CONNECTOR_INK) connector.color = raw.color;
    const ink = laneHex(raw.ink);
    if (ink && ink !== CONNECTOR_INK) connector.ink = ink;
    if (raw.dashed) connector.dashed = true;
  copyWeight(connector, raw);
    if (knownEnds(raw.ends)) connector.ends = raw.ends;
    else if (madeJoint) connector.ends = "none";
    const elbows = sanitizeElbows(raw.points);
    if (elbows.length >= 3) connector.elbows = elbows.slice(1, -1);
    connectors.push(connector);
  }
  return { shapes, connectors };
}

function openForeignSheets(sheets) {
  closeEditor(false);
  const before = serialize();
  const pages = (sheets.length ? sheets : [{ shapes: [], connectors: [] }]).map((sheet, index) => {
    const built = foreignPage(sheet);
    return pageFromRaw({
      name: sheet.name || ui("page-name", { n: index + 1 }),
      shapes: built.shapes,
      connectors: built.connectors,
    }, index + 1);
  });
  installPages(pages, 0);
  commitChange(before);
  state.savedSnapshot = serialize();
  persistDraft();
  hideConfirm();
  render();
}

function openForeignVisio(result) {
  const sheets = result.sheets && result.sheets.length
    ? result.sheets
    : [{ name: ui("page-name", { n: 1 }), shapes: result.shapes, connectors: result.connectors }];
  openForeignSheets(sheets);
}

function dataUrlBytes(href) {
  const match = String(href || "").match(/^data:image\/(?:png|jpeg);base64,([A-Za-z0-9+/=]+)$/);
  if (!match) return null;
  try {
    const binary = atob(match[1]);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
    return bytes;
  } catch (error) {
    return null;
  }
}

function pngBytesFromHref(href) {
  const bytes = dataUrlBytes(href);
  if (!bytes) return Promise.resolve(null);
  if (bytes[0] === 0x89) return Promise.resolve(bytes);
  return new Promise((resolve) => {
    const image = new Image();
    image.onload = () => {
      try {
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, image.naturalWidth);
        canvas.height = Math.max(1, image.naturalHeight);
        const context = canvas.getContext("2d");
        if (!context) {
          resolve(null);
          return;
        }
        context.drawImage(image, 0, 0);
        canvas.toBlob(async (blob) => {
          try {
            resolve(blob ? new Uint8Array(await blob.arrayBuffer()) : null);
          } catch (error) {
            resolve(null);
          }
        }, "image/png");
      } catch (error) {
        resolve(null);
      }
    };
    image.onerror = () => resolve(null);
    image.src = href;
  });
}

async function importVisio(buffer) {
  let result;
  try {
    result = await window.MisioVisio.read(buffer);
  } catch (error) {
    setStatus(ui("bad-visio"));
    reportClientError(error && error.message, "import-visio");
    return;
  }
  try {
    if (result.misio) {
      if (!openText(result.misio)) return;
    } else {
      openForeignVisio(result);
    }
  } catch (error) {
    setStatus(ui("bad-visio"));
    reportClientError(error && error.message, "import-visio");
    return;
  }
  setStatus(ui(result.pages > 1 ? "opened-visio-page" : "opened-visio", { n: result.pages }));
  noteUse("import-visio");
  return true;
}

async function exportVisio(options) {
  const saveFile = !options || options.download !== false;
  const embed = !options || options.embed !== false;
  if (state.editor) closeEditor(true);
  const drawn = state.pages.some((page) => page.shapes.length || page.connectors.length);
  if (!drawn) {
    setStatus(ui("visio-empty"));
    return null;
  }
  const suggested = suggestedFileName("vsdx");
  let handle = null;
  if (saveFile) {
    handle = await pickSaveFile(suggested, "application/vnd.ms-visio.drawing", ui("file-kind-visio"), [".vsdx"]);
    if (handle === false) return null;
  }
  const savedDoc = state.doc;
  const savedPage = state.page;
  const sheets = [];
  try {
    for (const page of state.pages) {
      state.doc = page;
      const images = {};
      for (const shape of page.shapes) {
        if (shape.image) {
          const png = await pngBytesFromHref(shape.image);
          if (png) images[String(shape.id)] = png;
          continue;
        }
        if (shape.type === "legend" || symbolPack(shape.type) || shape.symbol) {
          const png = await rasterShape(shape);
          if (png) images[String(shape.id)] = png;
        }
      }
      sheets.push({
        name: page.name || "Page 1",
        images,
        shapes: page.shapes.map((shape) => ({
          ...shape,
          fill: shape.type === "lane" ? laneFills(shape, false).head : (laneHex(shape.fill) || "#fffcf7"),
          line: laneHex(shape.line) || "#1c1915",
          noFill: shape.type !== "lane" && Boolean(shape.noFill),
          ink: laneHex(shape.ink),
        })),
        connectors: page.connectors.map((connector) => ({
          ...connector,
          ends: connectorEnds(connector),
          color: connector.color || CONNECTOR_INK,
          ink: laneHex(connector.ink) || "",
          dashed: Boolean(connector.dashed),
          weight: Number(connector.weight) > 0 ? Number(connector.weight) : 1.5,
          points: connectorPoints(connector) || [],
        })).filter((connector) => connector.points.length >= 2),
      });
    }
  } catch (error) {
    setStatus(ui("bad-visio"));
    reportClientError(error && error.message, "export-visio");
    return null;
  } finally {
    state.doc = savedDoc;
    state.page = savedPage;
  }
  let bytes;
  try {
    bytes = window.MisioVisio.write({ json: serialize(), sheets }, { embed });
  } catch (error) {
    setStatus(ui("bad-visio"));
    reportClientError(error && error.message, "export-visio");
    return null;
  }
  if (!saveFile) return bytes;
  let name = suggested;
  try {
    if (handle) {
      name = await writePickedFile(handle, bytes, "application/vnd.ms-visio.drawing") || suggested;
      noteDownload(name, bytes, "application/vnd.ms-visio.drawing");
    } else {
      download(suggested, bytes, "application/vnd.ms-visio.drawing");
    }
  } catch (error) {
    setStatus(ui("save-failed"));
    reportClientError(error && error.message, "export-visio");
    return null;
  }
  state.savedSnapshot = serialize();
  persistDraft();
  updateChrome();
  setStatus(ui(sheets.length > 1 ? "saved-visio-pages" : "saved-visio", { n: sheets.length, name }));
  noteUse("export-visio");
  return bytes;
}

async function saveDoc() {
  if (state.editor) closeEditor(true);
  const text = serialize();
  const suggested = suggestedFileName("json");
  let name = "";
  try {
    name = await saveToDisk(suggested, text, "application/json", ui("file-kind-misio"), [".json"]);
  } catch (error) {
    setStatus(ui("save-failed"));
    reportClientError(error && error.message, "save");
    return;
  }
  if (!name) return;
  rememberFileName(name);
  state.savedSnapshot = text;
  persistDraft();
  updateChrome();
  setStatus(ui("saved", { name }));
  noteUse("save");
}

function withPage(page, fn) {
  if (!page || page === state.doc) return fn();
  const savedDoc = state.doc;
  const savedPage = state.page;
  state.doc = page;
  try {
    return fn();
  } finally {
    state.doc = savedDoc;
    state.page = savedPage;
  }
}

function pagesToExport() {
  const pages = state.pages.length ? state.pages : [state.doc];
  const drawn = pages.some((page) => page.shapes.length || page.connectors.length || page.background);
  return drawn ? pages : [];
}

function exportHeading(page, index) {
  const fallback = ui("page-name", { n: (index || 0) + 1 });
  const name = String((page && page.name) || "").trim();
  if (name && name !== fallback) return name;
  return withPage(page || state.doc, diagramTitle);
}

function exportSvgString(page) {
  return withPage(page || state.doc, () => {
    const bounds = contentBounds();
    const out = el("svg", {
      xmlns: SVGNS,
      width: Math.ceil(bounds.w),
      height: Math.ceil(bounds.h),
      viewBox: `${bounds.x} ${bounds.y} ${bounds.w} ${bounds.h}`,
    });
    const title = el("title", {}, out);
    const index = Math.max(0, state.pages.indexOf(state.doc));
    title.textContent = exportHeading(state.doc, index);
    el("rect", { x: bounds.x, y: bounds.y, width: bounds.w, height: bounds.h, fill: "#fffcf7" }, out);
    plainDraw = true;
    addArrowMarkers(el("defs", {}, out));
    try {
      drawDiagram(out, false);
    } finally {
      plainDraw = false;
    }
    return `<?xml version="1.0" encoding="UTF-8"?>\n${new XMLSerializer().serializeToString(out)}`;
  });
}

function exportSvgDocument(pages) {
  const gap = 56;
  const labelH = 36;
  const sheets = pages.map((page) => {
    const xml = exportSvgString(page);
    const parsed = new DOMParser().parseFromString(xml, "image/svg+xml");
    const svg = parsed.documentElement;
    const titleNode = svg.querySelector("title");
    return {
      name: titleNode ? titleNode.textContent : (page.name || "Page"),
      width: Number(svg.getAttribute("width")) || 320,
      height: Number(svg.getAttribute("height")) || 180,
      viewBox: svg.getAttribute("viewBox") || "0 0 320 180",
      svg,
    };
  });
  const width = Math.max(...sheets.map((sheet) => sheet.width));
  const height = sheets.reduce((sum, sheet) => sum + labelH + sheet.height, 0) + gap * (sheets.length - 1);
  const out = el("svg", {
    xmlns: SVGNS,
    width: Math.ceil(width),
    height: Math.ceil(height),
  });
  const title = el("title", {}, out);
  title.textContent = "Misio";
  let y = 0;
  for (const sheet of sheets) {
    const label = el("text", {
      x: 4,
      y: y + 24,
      fill: "#1c1915",
      "font-family": "Segoe UI, Helvetica Neue, sans-serif",
      "font-size": 18,
      "font-weight": 600,
    }, out);
    label.textContent = sheet.name;
    y += labelH;
    const holder = el("svg", {
      x: 0,
      y,
      width: sheet.width,
      height: sheet.height,
      viewBox: sheet.viewBox,
    }, out);
    while (sheet.svg.firstChild) holder.appendChild(sheet.svg.firstChild);
    y += sheet.height + gap;
  }
  return `<?xml version="1.0" encoding="UTF-8"?>\n${new XMLSerializer().serializeToString(out)}`;
}

async function exportSvg() {
  if (state.editor) closeEditor(true);
  const pages = pagesToExport();
  if (!pages.length) {
    setStatus(ui("export-none"));
    return;
  }
  const suggested = suggestedFileName("svg");
  const handle = await pickSaveFile(suggested, "image/svg+xml", ui("file-kind-svg"), [".svg"]);
  if (handle === false) return;
  let body;
  try {
    body = pages.length > 1 ? exportSvgDocument(pages) : exportSvgString(pages[0]);
  } catch (error) {
    setStatus(ui("export-failed"));
    reportClientError(error && error.message, "export-svg");
    return;
  }
  let name = suggested;
  try {
    if (handle) {
      name = await writePickedFile(handle, body, "image/svg+xml") || suggested;
      noteDownload(name, body, "image/svg+xml");
    } else {
      download(suggested, body, "image/svg+xml");
    }
  } catch (error) {
    setStatus(ui("save-failed"));
    reportClientError(error && error.message, "export-svg");
    return;
  }
  setStatus(ui(pages.length > 1 ? "exported-svg-pages" : "exported-svg", { n: pages.length, name }));
  noteUse("export-svg");
}

function editTargetAt(world) {
  const shape = hitShape(world);
  if (shape && shape.type !== "legend") return { kind: "shape", id: shape.id };
  const connector = hitConnector(world);
  if (connector) return { kind: "connector", id: connector.id };
  return null;
}

const heldKeys = new Set();

function modifierHeld(event) {
  return Boolean(
    (event && (event.shiftKey || event.ctrlKey || event.metaKey))
    || heldKeys.has("Control")
    || heldKeys.has("Meta")
    || heldKeys.has("Shift")
  );
}

function wantsTextEdit(event, target) {
  if (modifierHeld(event)) return false;
  if (target && target.kind === "shape") {
    const shape = getShape(target.id);
    if (shape && shape.type === "offpage") return false;
  }
  if (!target) {
    lastEditPress = null;
    return false;
  }
  const now = performance.now();
  const repeat = event.detail >= 2 || Boolean(
    lastEditPress
    && now - lastEditPress.time < 500
    && lastEditPress.kind === target.kind
    && lastEditPress.id === target.id
  );
  lastEditPress = { kind: target.kind, id: target.id, time: now };
  return repeat;
}

function shapesTouching(a, b) {
  const x1 = Math.min(a.x, b.x);
  const y1 = Math.min(a.y, b.y);
  const x2 = Math.max(a.x, b.x);
  const y2 = Math.max(a.y, b.y);
  return state.doc.shapes.filter((shape) => {
    if (shape.type === "lane") return false;
    return shape.x < x2 && shape.x + shape.w > x1 && shape.y < y2 && shape.y + shape.h > y1;
  });
}

function marqueeGesture(world, event, base, laneId) {
  return {
    type: "marquee",
    start: { x: world.x, y: world.y },
    pointer: { x: world.x, y: world.y },
    client: { x: event.clientX, y: event.clientY },
    pointerId: event.pointerId,
    armed: false,
    base: base.slice(),
    laneId: laneId || null,
  };
}

function onPointerDown(event) {
  if (event.target === textarea) return;
  if (event.button === 1 || (event.button === 0 && state.spaceDown)) {
    event.preventDefault();
    state.gesture = { type: "pan", sx: event.clientX, sy: event.clientY, vx: state.view.x, vy: state.view.y };
    wrap.setPointerCapture(event.pointerId);
    render();
    return;
  }
  if (event.button !== 0) return;
  const world = clientToWorld(event.clientX, event.clientY);
  if (paintAt(world, event)) return;
  const target = editTargetAt(world);
  if (wantsTextEdit(event, target)) {
    editOnUp = target;
    state.gesture = null;
    event.preventDefault();
    return;
  }
  if (state.editor) closeEditor(true);
  if (state.tool === "bus") {
    state.gesture = { type: "bus", sx: maybeSnap(world.x), sy: maybeSnap(world.y), pointer: world, before: serialize() };
    wrap.setPointerCapture(event.pointerId);
    render();
    return;
  }
  if (state.tool === "connect") {
    const shape = hitShape(world);
    const nearest = shape && shape.type !== "lane" ? nearestPort(shape, world) : null;
    const port = hitPort(world) || (nearest ? { id: shape.id, port: nearest } : null);
    if (port && port.port) {
      state.gesture = { type: "connect", fromId: port.id, fromPort: port.port, pointer: world, before: serialize() };
      state.selection = { kind: "shape", id: port.id };
      wrap.setPointerCapture(event.pointerId);
      wrap.style.cursor = "crosshair";
      render();
    }
    return;
  }
  if (state.tool === "select" && !modifierHeld(event)) {
    const decision = hitNoCaption(world);
    if (decision) {
      selectShapes([decision.id]);
      state.gesture = {
        type: "no-side",
        id: decision.id,
        pointer: world,
        client: { x: event.clientX, y: event.clientY },
        before: serialize(),
        armed: false,
      };
      wrap.setPointerCapture(event.pointerId);
      event.preventDefault();
      render();
      return;
    }
  }
  const handle = hitHandle(world);
  if (handle) {
    const frame = selectedFrame();
    const background = state.selection.kind === "background";
    state.gesture = {
      type: "resize",
      id: background ? "" : frame.id,
      background,
      corner: handle,
      before: serialize(),
      origin: { x: frame.x, y: frame.y, w: frame.w, h: frame.h },
    };
    frame.origin = state.gesture.origin;
    wrap.setPointerCapture(event.pointerId);
    return;
  }
  const wireHandle = state.tool === "select" ? hitConnectorHandle(world) : null;
  if (wireHandle && (wireHandle.kind === "from" || wireHandle.kind === "to")) {
    const connector = selectedConnector();
    state.gesture = {
      type: "rewire",
      id: connector.id,
      end: wireHandle.kind,
      pointer: world,
      before: serialize(),
    };
    wrap.setPointerCapture(event.pointerId);
    render();
    return;
  }
  if (wireHandle && wireHandle.kind === "bend") {
    const connector = selectedConnector();
    state.selection = { kind: "connector", id: connector.id };
    state.gesture = bendGesture(connector, world, event, wireHandle.segment);
    render();
    return;
  }
  const port = hitPort(world);
  if (port && state.tool === "select" && !modifierHeld(event)) {
    state.gesture = { type: "connect", fromId: port.id, fromPort: port.port, pointer: world, before: serialize() };
    state.selection = { kind: "shape", id: port.id };
    wrap.setPointerCapture(event.pointerId);
    render();
    return;
  }
  if (state.tool === "select") {
    const pictureFront = Boolean(state.doc.background && state.doc.background.front);
    if (pictureFront && hitBackground(world) && !modifierHeld(event)) {
      const background = state.doc.background;
      state.selection = { kind: "background" };
      state.gesture = {
        type: "move",
        background: true,
        origins: { background: { x: background.x, y: background.y } },
        start: { x: world.x, y: world.y },
        pointer: { x: event.clientX, y: event.clientY },
        pointerId: event.pointerId,
        before: serialize(),
        armed: false,
      };
      render();
      return;
    }
    const shape = hitShape(world);
    if (shape) {
      if (modifierHeld(event) && shape.type === "lane") {
        state.gesture = marqueeGesture(world, event, selectedShapeIds(), shape.id);
        render();
        return;
      }
      let ids = selectedShapeIds();
      const addToSelection = modifierHeld(event);
      if (addToSelection) {
        ids = ids.includes(shape.id) ? ids.filter((id) => id !== shape.id) : ids.concat(shape.id);
        selectShapes(ids);
        if (!ids.includes(shape.id)) {
          state.gesture = null;
          render();
          return;
        }
      } else if (!ids.includes(shape.id)) {
        ids = [shape.id];
        selectShapes(ids);
      }
      if (addToSelection && ids.length > 1) setStatus(ui("selected-many", { n: ids.length }));
      const origins = {};
      const moving = new Set(selectedShapeIds());
      for (const id of selectedShapeIds()) {
        const item = getShape(id);
        origins[id] = { x: item.x, y: item.y };
        if (item.type !== "lane") continue;
        for (const inner of shapesInsideLane(item)) {
          if (moving.has(inner.id)) continue;
          moving.add(inner.id);
          origins[inner.id] = { x: inner.x, y: inner.y };
        }
      }
      state.gesture = {
        type: "move",
        id: shape.id,
        origins,
        bendOrigins: movingBendOrigins(moving),
        start: { x: world.x, y: world.y },
        pointer: { x: event.clientX, y: event.clientY },
        pointerId: event.pointerId,
        before: serialize(),
        armed: false,
      };
      render();
      return;
    }
    const connector = hitConnector(world);
    if (connector) {
      state.selection = { kind: "connector", id: connector.id };
      state.gesture = bendGesture(connector, world, event);
      render();
      return;
    }
    if (hitBackground(world)) {
      const background = state.doc.background;
      state.selection = { kind: "background" };
      state.gesture = {
        type: "move",
        background: true,
        origins: { background: { x: background.x, y: background.y } },
        start: { x: world.x, y: world.y },
        pointer: { x: event.clientX, y: event.clientY },
        pointerId: event.pointerId,
        before: serialize(),
        armed: false,
      };
      render();
      return;
    }
    if (modifierHeld(event)) {
      state.gesture = marqueeGesture(world, event, selectedShapeIds(), null);
      render();
      return;
    }
  }
  state.selection = null;
  state.gesture = { type: "pan", sx: event.clientX, sy: event.clientY, vx: state.view.x, vy: state.view.y };
  wrap.setPointerCapture(event.pointerId);
  render();
}

function onPointerMove(event) {
  if (event.target === textarea || nativePortDrag) return;
  const world = clientToWorld(event.clientX, event.clientY);
  const gesture = state.gesture;
  if (!gesture) {
    const port = hitPort(world);
    const shape = hitShape(world);
    const hover = port
      ? { kind: "port", id: port.id, port: port.port }
      : shape
        ? { kind: "shape", id: shape.id }
        : null;
    const sameHover = Boolean(state.hover) === Boolean(hover)
      && (!hover || (state.hover.kind === hover.kind && state.hover.id === hover.id && state.hover.port === hover.port));
    state.hover = hover;
    const cursor = cursorFor(world);
    if (wrap.style.cursor !== cursor) wrap.style.cursor = cursor;
    if (!sameHover) render();
    return;
  }
  if (gesture.type === "no-side") {
    const dx = event.clientX - gesture.client.x;
    const dy = event.clientY - gesture.client.y;
    if (!gesture.armed && dx * dx + dy * dy < 16) return;
    gesture.armed = true;
    gesture.pointer = world;
    wrap.style.cursor = "grabbing";
    render();
    return;
  }
  if (gesture.type === "pan") {
    state.view.x = gesture.vx + (event.clientX - gesture.sx);
    state.view.y = gesture.vy + (event.clientY - gesture.sy);
    render();
    return;
  }
  if (gesture.type === "marquee") {
    if (!gesture.armed) {
      const dx = event.clientX - gesture.client.x;
      const dy = event.clientY - gesture.client.y;
      if (dx * dx + dy * dy < 16) return;
      gesture.armed = true;
      wrap.setPointerCapture(gesture.pointerId);
    }
    gesture.pointer = world;
    render();
    return;
  }
  if (gesture.type === "move") {
    if (!gesture.armed) {
      const dx = event.clientX - gesture.pointer.x;
      const dy = event.clientY - gesture.pointer.y;
      if (dx * dx + dy * dy < 16) return;
      gesture.armed = true;
      wrap.setPointerCapture(gesture.pointerId);
    }
    const dx = world.x - gesture.start.x;
    const dy = world.y - gesture.start.y;
    if (gesture.background) {
      const origin = gesture.origins.background;
      state.doc.background.x = maybeSnap(origin.x + dx);
      state.doc.background.y = maybeSnap(origin.y + dy);
      render();
      return;
    }
    for (const [id, origin] of Object.entries(gesture.origins)) {
      const shape = getShape(id);
      if (!shape) continue;
      shape.x = maybeSnap(origin.x + dx);
      shape.y = maybeSnap(origin.y + dy);
    }
    applyBendShift(gesture.origins, gesture.bendOrigins);
    render();
    return;
  }
  if (gesture.type === "resize") {
    const shape = gesture.background ? state.doc.background : getShape(gesture.id);
    if (!shape) return;
    shape.origin = gesture.origin;
    resizeShape(shape, gesture.corner, world);
    render();
    return;
  }
  if (gesture.type === "bend") {
    if (!gesture.armed) {
      const dx = event.clientX - gesture.pointer.x;
      const dy = event.clientY - gesture.pointer.y;
      if (dx * dx + dy * dy < 16) return;
      gesture.armed = true;
      wrap.setPointerCapture(gesture.pointerId);
    }
    const connector = getConnector(gesture.id);
    if (connector) applySegmentDrag(connector, gesture, world);
    render();
    return;
  }
  if (gesture.type === "rewire") {
    gesture.pointer = world;
    const connector = getConnector(gesture.id);
    const otherId = connector ? (gesture.end === "from" ? connector.toId : connector.fromId) : "";
    const port = connector ? portTarget(world, otherId) : null;
    state.hover = port ? { kind: "port", id: port.id, port: port.port } : null;
    render();
    return;
  }
  if (gesture.type === "connect") {
    gesture.pointer = world;
    const port = portTarget(world, gesture.fromId);
    state.hover = port ? { kind: "port", id: port.id, port: port.port } : null;
    render();
    return;
  }
  if (gesture.type === "bus") {
    gesture.pointer = world;
    render();
  }
}

function applyConnectorEnds(value) {
  if (value !== "auto" && !knownEnds(value)) return;
  state.connectorEnds = value;
  const selected = state.selection && state.selection.kind === "connector"
    ? getConnector(state.selection.id)
    : null;
  if (!selected) {
    setStatus(ui("ends-next-" + value));
    return;
  }
  const before = serialize();
  if (value === "auto") delete selected.ends;
  else selected.ends = value;
  commitChange(before);
  render();
  setStatus(ui("ends-set-" + value));
}

function busVertical(shape) {
  const angle = shapeAngle(shape);
  return angle === 90 || angle === 270;
}

function busAt(point) {
  let best = null;
  let bestDistance = 22;
  for (const shape of state.doc.shapes) {
    if (shape.type !== "bus") continue;
    const vertical = busVertical(shape);
    if (vertical) {
      if (point.y < shape.y || point.y > shape.y + shape.h) continue;
    } else if (point.x < shape.x || point.x > shape.x + shape.w) continue;
    const center = shapeCenter(shape);
    const distance = vertical ? Math.abs(point.x - center.x) : Math.abs(point.y - center.y);
    if (distance <= bestDistance) {
      best = shape;
      bestDistance = distance;
    }
  }
  return best;
}

function tapOnBus(bus, point, fromId) {
  const vertical = busVertical(bus);
  const center = shapeCenter(bus);
  const along = vertical
    ? Math.min(Math.max(point.y, bus.y + 8), bus.y + bus.h - 8)
    : Math.min(Math.max(point.x, bus.x + 8), bus.x + bus.w - 8);
  const cx = vertical ? center.x : along;
  const cy = vertical ? along : center.y;
  const source = getShape(fromId);
  const port = vertical
    ? ((source ? source.x + source.w / 2 : point.x) <= cx ? "left" : "right")
    : ((source ? source.y + source.h / 2 : point.y) <= cy ? "top" : "bottom");
  const existing = state.doc.shapes.find((shape) =>
    shape.type === "arei-node"
    && Math.abs(shape.x + shape.w / 2 - cx) <= 14
    && Math.abs(shape.y + shape.h / 2 - cy) <= 14);
  if (existing) return { id: existing.id, port };
  const node = {
    id: uid(),
    type: "arei-node",
    x: cx - 20,
    y: cy - 20,
    w: 40,
    h: 40,
    text: "",
  };
  state.doc.shapes.push(node);
  return { id: node.id, port };
}

function wireDroppedShape(shape, point) {
  if (shape.type === "bus" || shape.type === "arei-node" || shape.type === "legend" || shape.type === "lane") return;
  const bus = busAt(point);
  if (!bus) return;
  const center = shapeCenter(bus);
  const vertical = busVertical(bus);
  const gap = GRID;
  let fromPort = "bottom";
  if (vertical) {
    const left = point.x <= center.x;
    shape.x = left ? maybeSnap(center.x - gap - shape.w) : maybeSnap(center.x + gap);
    shape.y = maybeSnap(point.y - shape.h / 2);
    fromPort = left ? "right" : "left";
  } else {
    const above = point.y <= center.y;
    shape.x = maybeSnap(point.x - shape.w / 2);
    shape.y = above ? maybeSnap(center.y - gap - shape.h) : maybeSnap(center.y + gap);
    fromPort = above ? "bottom" : "top";
  }
  const symbol = customSymbol(shape);
  if (symbol) {
    const facing = symbol.ports.find((item) => item.dir === fromPort) || symbol.ports[0];
    if (!facing) return;
    fromPort = facing.id;
  }
  const tap = tapOnBus(bus, shapeCenter(shape), shape.id);
  state.doc.connectors.push({
    id: uid(),
    fromId: shape.id,
    fromPort,
    toId: tap.id,
    toPort: tap.port,
    text: "",
  });
}

function resolveTarget(fromId, point) {
  const direct = portTarget(point, fromId);
  const directShape = direct && getShape(direct.id);
  if (directShape && directShape.type === "bus") return tapOnBus(directShape, point, fromId);
  if (direct) return direct;
  const bus = busAt(point);
  if (bus && bus.id !== fromId) return tapOnBus(bus, point, fromId);
  return null;
}

function addConnector(fromId, fromPort, target) {
  if (!target || target.id === fromId || !getShape(fromId) || !getShape(target.id)) return null;
  const connector = {
    id: uid(),
    fromId,
    fromPort,
    toId: target.id,
    toPort: target.port,
    text: "",
  };
  if (knownEnds(state.connectorEnds)) connector.ends = state.connectorEnds;
  state.doc.connectors.push(connector);
  state.selection = { kind: "connector", id: connector.id };
  return connector;
}

function finishGesture() {
  const gesture = state.gesture;
  if (!gesture) return;
  state.gesture = null;
  if (gesture.type === "move" || gesture.type === "resize") {
    const shape = gesture.background ? state.doc.background : getShape(gesture.id);
    if (shape) delete shape.origin;
    commitChange(gesture.before);
  } else if (gesture.type === "marquee") {
    if (gesture.armed) {
      const ids = gesture.base.slice();
      for (const shape of shapesTouching(gesture.start, gesture.pointer)) {
        if (!ids.includes(shape.id)) ids.push(shape.id);
      }
      selectShapes(ids);
      if (ids.length > 1) setStatus(ui("selected-many", { n: ids.length }));
    } else if (gesture.laneId) {
      const ids = gesture.base.includes(gesture.laneId)
        ? gesture.base.filter((id) => id !== gesture.laneId)
        : gesture.base.concat(gesture.laneId);
      selectShapes(ids);
    }
  } else if (gesture.type === "bend") {
    if (gesture.armed) {
      const connector = getConnector(gesture.id);
      if (connector && routeIsAutomatic(connector)) {
        delete connector.elbows;
        delete connector.bend;
      }
      if (commitChange(gesture.before)) setStatus(ui("bend-set"));
    }
  } else if (gesture.type === "rewire") {
    const connector = getConnector(gesture.id);
    if (connector) {
      const otherId = gesture.end === "from" ? connector.toId : connector.fromId;
      const target = resolveTarget(otherId, gesture.pointer);
      if (target && target.id !== otherId) {
        if (gesture.end === "from") {
          connector.fromId = target.id;
          connector.fromPort = target.port;
        } else {
          connector.toId = target.id;
          connector.toPort = target.port;
        }
        if (commitChange(gesture.before)) setStatus(ui("rewired"));
      } else setStatus(ui("rewire-none"));
    }
  } else if (gesture.type === "no-side") {
    const shape = getShape(gesture.id);
    if (shape) {
      const next = gesture.armed ? noSideAt(shape, gesture.pointer) : (noSideOf(shape) === "left" ? "right" : "left");
      if (setDecisionNoSide(shape, next) && commitChange(gesture.before)) {
        setStatus(ui(next === "left" ? "no-side-left-set" : "no-side-right-set"));
      }
    }
  } else if (gesture.type === "connect" && !nativePortDrag) {
    const target = resolveTarget(gesture.fromId, gesture.pointer);
    if (addConnector(gesture.fromId, gesture.fromPort, target)) commitChange(gesture.before);
  } else if (gesture.type === "bus") {
    const end = gesture.pointer || { x: gesture.sx, y: gesture.sy };
    const x1 = maybeSnap(Math.min(gesture.sx, end.x));
    const x2 = maybeSnap(Math.max(gesture.sx, end.x));
    if (x2 - x1 >= MIN_SIZE) {
      const shape = {
        id: uid(),
        type: "bus",
        x: x1,
        y: maybeSnap(gesture.sy) - 20,
        w: x2 - x1,
        h: 40,
        text: "",
      };
      state.doc.shapes.push(shape);
      selectShapes([shape.id]);
      commitChange(gesture.before);
      setStatus(ui("bus-added"));
    }
  }
  nativePortDrag = false;
  state.hover = null;
  wrap.style.cursor = "";
  render();
}

function onPointerUp(event) {
  if (editOnUp) {
    const target = editOnUp;
    editOnUp = null;
    state.gesture = null;
    if (wrap.hasPointerCapture(event.pointerId)) wrap.releasePointerCapture(event.pointerId);
    openEditor(target.kind, target.id);
    return;
  }
  if (state.gesture) finishGesture();
  if (wrap.hasPointerCapture(event.pointerId)) wrap.releasePointerCapture(event.pointerId);
}

function onWheel(event) {
  event.preventDefault();
  const factor = event.deltaY < 0 ? 1.1 : 1 / 1.1;
  zoomAt(event.clientX, event.clientY, state.view.scale * factor);
}

let nativeStencilDrag = false;
let nativePortDrag = false;
let editOnUp = null;
let lastEditPress = null;

function startStencilDrag(master, event) {
  nativeStencilDrag = false;
  const ghost = document.createElement("div");
  ghost.className = "ghost";
  ghost.textContent = labelFor(master.type);
  document.body.appendChild(ghost);
  const move = (moveEvent) => {
    ghost.style.left = `${moveEvent.clientX + 12}px`;
    ghost.style.top = `${moveEvent.clientY + 12}px`;
  };
  const up = (upEvent) => {
    const usedNative = nativeStencilDrag;
    nativeStencilDrag = false;
    ghost.remove();
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", up);
    if (usedNative) return;
    const hit = document.elementFromPoint(upEvent.clientX, upEvent.clientY);
    if (hit && wrap.contains(hit)) addShape(master, clientToWorld(upEvent.clientX, upEvent.clientY));
  };
  move(event);
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", up);
}

function onStencilDragStart(master, event) {
  nativeStencilDrag = true;
  event.dataTransfer.setData("application/x-misio-shape", master.type);
  event.dataTransfer.effectAllowed = "copy";
  const ghost = document.createElement("div");
  ghost.className = "ghost";
  ghost.textContent = labelFor(master.type);
  ghost.style.top = "-1000px";
  document.body.appendChild(ghost);
  event.dataTransfer.setDragImage(ghost, 12, 12);
  window.setTimeout(() => ghost.remove(), 0);
}

function masterButton(master) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "master";
  button.draggable = true;
  button.dataset.type = master.type;
  button.title = labelFor(master.type);
  const icon = document.createElementNS(SVGNS, "svg");
  icon.setAttribute("viewBox", "0 0 76 40");
  icon.setAttribute("aria-hidden", "true");
  plainDraw = true;
  drawOutline(icon, { type: master.type, symbol: master.symbol, x: 8, y: 4, w: 60, h: 32, text: "" }, {
    fill: "#fffcf7",
    stroke: "#1c1915",
    sw: 1.5,
    selected: false,
  });
  plainDraw = false;
  const name = document.createElement("span");
  name.dataset.lang = master.type;
  name.textContent = labelFor(master.type);
  button.append(icon, name);
  button.addEventListener("dragstart", (event) => onStencilDragStart(master, event));
  button.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return;
    startStencilDrag(master, event);
  });
  button.addEventListener("keydown", (event) => {
    if (event.key !== "Enter") return;
    event.preventDefault();
    addShape(master, viewCenter());
  });
  return button;
}

function symbolGroup(fallback, nodes, nested, key) {
  const details = document.createElement("details");
  details.className = nested ? "symbol-group symbol-group-nested" : "symbol-group";
  const summary = document.createElement("summary");
  if (key) {
    summary.dataset.lang = `group:${key}`;
    summary.textContent = labelFor(`group:${key}`);
  } else {
    summary.textContent = fallback;
  }
  summary.dataset.uiTitle = nested ? "group-symbols" : "group-group";
  summary.title = ui(summary.dataset.uiTitle);
  const list = document.createElement("div");
  list.className = "symbol-group-items";
  for (const node of nodes) list.appendChild(node);
  details.append(summary, list);
  return details;
}

function copiedRecords() {
  const ids = new Set(selectedShapeIds());
  if (!ids.size) return null;
  return {
    shapes: state.doc.shapes.filter((shape) => ids.has(shape.id)).map(shapeRecord),
    connectors: state.doc.connectors
      .filter((connector) => ids.has(connector.fromId) && ids.has(connector.toId))
      .map(connectorRecord),
  };
}

function stampCopies(records, dx, dy) {
  const before = serialize();
  const map = new Map();
  const ids = [];
  for (const raw of records.shapes) {
    const shape = {
      id: uid(),
      type: raw.type,
      x: maybeSnap(Number(raw.x) + dx),
      y: maybeSnap(Number(raw.y) + dy),
      w: raw.w,
      h: raw.h,
      text: raw.text,
    };
    if (raw.type === "lane") {
      shape.axis = raw.axis === "column" ? "column" : "row";
      const color = laneHex(raw.color);
      if (color) shape.color = color;
    } else {
      const fill = laneHex(raw.fill);
      const line = laneHex(raw.line);
      const ink = laneHex(raw.ink);
      if (fill) shape.fill = fill;
      if (line) shape.line = line;
      if (ink) shape.ink = ink;
      if (raw.noFill) shape.noFill = true;
      if (raw.noLine) shape.noLine = true;
      if (raw.dashed) shape.dashed = true;
      const weight = Number(raw.weight);
      if (Number.isFinite(weight) && weight >= 0.75 && weight <= 8 && Math.abs(weight - 1.5) > 0.2) {
        shape.weight = Math.round(weight * 10) / 10;
      }
      copyTextLayout(shape, raw);
      copyPicture(shape, raw);
    }
    if (shapeAngle(raw)) shape.rotation = shapeAngle(raw);
    if (raw.symbol) {
      const symbol = sanitizeSymbol(raw.symbol);
      if (symbol) shape.symbol = symbol;
    }
    map.set(String(raw.id), shape.id);
    state.doc.shapes.push(shape);
    ids.push(shape.id);
  }
  for (const raw of records.connectors) {
    const fromId = map.get(String(raw.fromId));
    const toId = map.get(String(raw.toId));
    if (!fromId || !toId) continue;
    const connector = {
      id: uid(),
      fromId,
      fromPort: raw.fromPort,
      toId,
      toPort: raw.toPort,
      text: raw.text,
    };
    if (knownEnds(raw.ends)) connector.ends = raw.ends;
    const color = laneHex(raw.color);
    if (color && color !== CONNECTOR_INK) connector.color = color;
    const ink = laneHex(raw.ink);
    if (ink && ink !== CONNECTOR_INK) connector.ink = ink;
    if (raw.dashed) connector.dashed = true;
  copyWeight(connector, raw);
    const elbows = sanitizeElbows(raw.elbows);
    if (elbows.length) {
      connector.elbows = elbows.map((point) => ({ x: point.x + dx, y: point.y + dy }));
    } else {
      const bend = sanitizeBend(raw.bend);
      if (bend) {
        connector.bend = bend.axis === "h"
          ? { axis: "h", y: bend.y + dy }
          : { axis: "v", x: bend.x + dx };
      }
    }
    state.doc.connectors.push(connector);
  }
  selectShapes(ids);
  commitChange(before);
  render();
  return ids.length;
}

function assignColor(target, key, value) {
  if (value) {
    if (target[key] === value) return false;
    target[key] = value;
    return true;
  }
  if (!target[key]) return false;
  delete target[key];
  return true;
}

function assignFlag(target, key, value) {
  if (value) {
    if (target[key]) return false;
    target[key] = true;
    return true;
  }
  if (!target[key]) return false;
  delete target[key];
  return true;
}

function captureFormat() {
  if (state.selection && state.selection.kind === "connector") {
    const connector = getConnector(state.selection.id);
    if (!connector) return null;
    return {
      kind: "connector",
      sourceId: connector.id,
      color: laneHex(connector.color) || "",
      ink: laneHex(connector.ink) || "",
      dashed: Boolean(connector.dashed),
      weight: connector.weight === 1 || connector.weight === 3 ? connector.weight : 0,
      ends: knownEnds(connector.ends) ? connector.ends : "",
    };
  }
  const ids = selectedShapeIds();
  const shape = ids.length ? getShape(ids[ids.length - 1]) : null;
  if (!shape || shape.type === "legend" || shape.type === "bus") return null;
  if (shape.type === "lane") {
    return { kind: "lane", sourceId: shape.id, color: laneHex(shape.color) || "" };
  }
  return {
    kind: "shape",
    sourceId: shape.id,
    fill: laneHex(shape.fill) || "",
    line: laneHex(shape.line) || "",
    ink: laneHex(shape.ink) || "",
    noFill: Boolean(shape.noFill),
    noLine: Boolean(shape.noLine),
    dashed: Boolean(shape.dashed),
    weight: shape.weight === 1 || shape.weight === 3 ? shape.weight : 0,
    fontSize: Number(shape.fontSize) >= 8 ? Math.round(Number(shape.fontSize)) : 0,
    valign: shape.valign === "top" || shape.valign === "bottom" ? shape.valign : "",
    halign: shape.halign === "left" || shape.halign === "right" ? shape.halign : "",
    ...(shape.type === "decision" ? { noSide: noSideOf(shape) } : {}),
  };
}

function formatStroke(format) {
  if (!format) return "";
  if (format.kind === "connector" || format.kind === "lane") return format.color || "";
  if (!format.noLine && format.line) return format.line;
  if (!format.noFill && format.fill) return format.fill;
  return "";
}

function applyFormatToConnector(connector, format) {
  if (!connector || !format) return false;
  let changed = false;
  if (format.kind === "connector") {
    changed = assignColor(connector, "color", format.color) || changed;
    changed = assignColor(connector, "ink", format.ink && format.ink !== CONNECTOR_INK ? format.ink : "") || changed;
    changed = assignFlag(connector, "dashed", format.dashed) || changed;
    changed = assignWeight(connector, format.weight === 1 || format.weight === 3 ? format.weight : 1.5) || changed;
    if (format.ends) {
      if (connector.ends !== format.ends) {
        connector.ends = format.ends;
        changed = true;
      }
    } else if (connector.ends) {
      delete connector.ends;
      changed = true;
    }
    return changed;
  }
  return assignColor(connector, "color", formatStroke(format));
}

function applyTextLayout(shape, format) {
  let changed = false;
  if (format.fontSize) {
    if (shape.fontSize !== format.fontSize) {
      shape.fontSize = format.fontSize;
      changed = true;
    }
  } else if (shape.fontSize) {
    delete shape.fontSize;
    changed = true;
  }
  for (const key of ["valign", "halign"]) {
    if (format[key]) {
      if (shape[key] !== format[key]) {
        shape[key] = format[key];
        changed = true;
      }
    } else if (shape[key]) {
      delete shape[key];
      changed = true;
    }
  }
  return changed;
}

function applyFormatToShape(shape, format) {
  if (!shape || !format || shape.type === "legend" || shape.type === "bus") return false;
  if (shape.type === "lane") {
    const color = formatStroke(format);
    return assignColor(shape, "color", color && color !== LANE_HEAD ? color : "");
  }
  if (format.kind !== "shape") {
    const color = formatStroke(format);
    let changed = assignColor(shape, "fill", color);
    changed = assignColor(shape, "line", color) || changed;
    if (color) {
      changed = assignFlag(shape, "noFill", false) || changed;
      changed = assignFlag(shape, "noLine", false) || changed;
      if (shape.type === "text" && shape.bare) {
        shape.bare = false;
        changed = true;
      }
    }
    if (format.kind === "connector") {
      changed = assignFlag(shape, "dashed", Boolean(format.dashed)) || changed;
      changed = assignWeight(shape, format.weight === 1 || format.weight === 3 ? format.weight : 1.5) || changed;
    }
    return changed;
  }
  let changed = assignColor(shape, "fill", format.fill);
  changed = assignColor(shape, "line", format.line) || changed;
  changed = assignColor(shape, "ink", format.ink) || changed;
  changed = assignFlag(shape, "noFill", format.noFill) || changed;
  changed = assignFlag(shape, "noLine", format.noLine) || changed;
  changed = applyStrokeStyle(shape, format) || changed;
  changed = applyTextLayout(shape, format) || changed;
  if (shape.type === "decision" && (format.noSide === "left" || format.noSide === "right")) {
    changed = setDecisionNoSide(shape, format.noSide) || changed;
  }
  if (shape.type === "text" && Boolean(shape.bare) !== Boolean(format.noFill)) {
    shape.bare = Boolean(format.noFill);
    changed = true;
  }
  return changed;
}

function applyStrokeStyle(shape, format) {
  let changed = false;
  if (format.weight === 1 || format.weight === 3) {
    if (shape.weight !== format.weight) {
      shape.weight = format.weight;
      changed = true;
    }
  } else if (shape.weight) {
    delete shape.weight;
    changed = true;
  }
  changed = assignFlag(shape, "dashed", Boolean(format.dashed)) || changed;
  return changed;
}

function copyFormat(sticky) {
  const format = captureFormat();
  if (!format) {
    setStatus(ui("format-none"));
    return;
  }
  if (state.tool !== "select") state.tool = "select";
  state.format = { ...format, armed: true, sticky: Boolean(sticky) };
  render();
  setStatus(ui(sticky ? "format-sticky" : "format-copied"));
}

function pasteFormat() {
  if (!state.format) {
    setStatus(ui("format-empty"));
    return;
  }
  const before = serialize();
  let changed = false;
  let found = false;
  if (state.selection && state.selection.kind === "connector") {
    const connector = getConnector(state.selection.id);
    found = Boolean(connector);
    if (connector && applyFormatToConnector(connector, state.format)) changed = true;
  } else {
    for (const shape of selectedShapeIds().map(getShape).filter(Boolean)) {
      found = true;
      if (applyFormatToShape(shape, state.format)) changed = true;
    }
  }
  if (changed) commitChange(before);
  if (!state.format.sticky) state.format.armed = false;
  render();
  if (!found) setStatus(ui("format-target"));
  else setStatus(ui(changed ? "format-painted" : "format-same"));
}

function paintAt(world, event) {
  if (!state.format || !state.format.armed || state.tool !== "select" || modifierHeld(event)) return false;
  const shape = hitShape(world);
  const connector = shape ? null : hitConnector(world);
  if (!shape && !connector) return false;
  if ((shape && shape.id === state.format.sourceId) || (connector && connector.id === state.format.sourceId)) return false;
  const before = serialize();
  const changed = shape
    ? applyFormatToShape(shape, state.format)
    : applyFormatToConnector(connector, state.format);
  if (shape) selectShapes([shape.id]);
  else state.selection = { kind: "connector", id: connector.id };
  if (!state.format.sticky) state.format.armed = false;
  if (changed) commitChange(before);
  render();
  setStatus(ui(changed ? "format-painted" : "format-same"));
  return true;
}

function copySelection() {
  const records = copiedRecords();
  if (!records) {
    setStatus(ui("copy-none"));
    return;
  }
  state.clipboard = records;
  const count = records.shapes.length;
  setStatus(count === 1 ? ui("copied-one") : ui("copied-many", { n: count }));
}

function pasteClipboard() {
  if (!state.clipboard || !state.clipboard.shapes.length) {
    setStatus(ui("paste-none"));
    return;
  }
  const count = stampCopies(state.clipboard, GRID, GRID);
  for (const shape of state.clipboard.shapes) {
    shape.x += GRID;
    shape.y += GRID;
  }
  setStatus(count === 1 ? ui("pasted-one") : ui("pasted-many", { n: count }));
}

function duplicateSelection() {
  const records = copiedRecords();
  if (!records) {
    setStatus(ui("duplicate-none"));
    return;
  }
  const count = stampCopies(records, GRID, GRID);
  setStatus(count === 1 ? ui("duplicated-one") : ui("duplicated-many", { n: count }));
}

function turnFrame(shape, clockwise) {
  const center = shapeCenter(shape);
  const w = shape.h;
  const h = shape.w;
  shape.w = w;
  shape.h = h;
  shape.x = center.x - w / 2;
  shape.y = center.y - h / 2;
  const angle = (shapeAngle(shape) + (clockwise ? 90 : 270)) % 360;
  if (angle) shape.rotation = angle;
  else delete shape.rotation;
}

function rotateSelection(clockwise) {
  if (state.selection && state.selection.kind === "background" && state.doc.background) {
    const before = serialize();
    turnFrame(state.doc.background, clockwise);
    commitChange(before);
    render();
    setStatus(ui(clockwise ? "rotate-cw" : "rotate-ccw"));
    return;
  }
  const shapes = selectedShapeIds().map(getShape).filter((shape) => shape && shape.type !== "lane" && shape.type !== "legend");
  if (!shapes.length) {
    setStatus(ui("rotate-none"));
    return;
  }
  const before = serialize();
  for (const shape of shapes) turnFrame(shape, clockwise);
  commitChange(before);
  render();
  setStatus(ui(clockwise ? "rotate-cw" : "rotate-ccw"));
}

function alignSelection(edge) {
  const shapes = selectedShapeIds().map(getShape).filter(Boolean);
  if (shapes.length < 2) {
    setStatus(ui("align-none"));
    return;
  }
  const before = serialize();
  const left = Math.min(...shapes.map((shape) => shape.x));
  const right = Math.max(...shapes.map((shape) => shape.x + shape.w));
  const top = Math.min(...shapes.map((shape) => shape.y));
  const bottom = Math.max(...shapes.map((shape) => shape.y + shape.h));
  const midX = (left + right) / 2;
  const midY = (top + bottom) / 2;
  for (const shape of shapes) {
    if (edge === "left") shape.x = left;
    else if (edge === "right") shape.x = right - shape.w;
    else if (edge === "center") shape.x = midX - shape.w / 2;
    else if (edge === "top") shape.y = top;
    else if (edge === "bottom") shape.y = bottom - shape.h;
    else if (edge === "middle") shape.y = midY - shape.h / 2;
  }
  commitChange(before);
  render();
  setStatus(ui("aligned-" + edge));
}

function matchSize(axis) {
  const shapes = selectedShapeIds().map(getShape).filter((shape) => shape && shape.type !== "legend");
  if (shapes.length < 2) {
    setStatus(ui("size-none"));
    return;
  }
  const reference = shapes[shapes.length - 1];
  const before = serialize();
  for (const shape of shapes) {
    const min = shape.type === "lane" ? laneMin(shape) : { w: MIN_SIZE, h: shape.type === "bus" ? 20 : MIN_SIZE };
    if (axis === "w") shape.w = Math.max(min.w, reference.w);
    else shape.h = Math.max(min.h, reference.h);
  }
  commitChange(before);
  render();
  setStatus(ui(axis === "w" ? "sized-width" : "sized-height"));
}

function restack(mode) {
  const backgroundSelected = state.selection && state.selection.kind === "background" && state.doc.background;
  if (backgroundSelected && !selectedShapeIds().length) {
    const before = serialize();
    const front = mode === "forward" || mode === "front";
    if (front) state.doc.background.front = true;
    else delete state.doc.background.front;
    commitChange(before);
    render();
    setStatus(ui(front ? "order-fronted" : "order-backed"));
    return;
  }
  const ids = new Set(selectedShapeIds().filter((id) => {
    const shape = getShape(id);
    return shape && shape.type !== "lane";
  }));
  if (!ids.size) {
    setStatus(ui("order-none"));
    return;
  }
  const before = serialize();
  const shapes = state.doc.shapes;
  const slots = [];
  for (let index = 0; index < shapes.length; index += 1) {
    if (shapes[index].type !== "lane") slots.push(index);
  }
  let order = slots.map((index) => shapes[index]);
  if (mode === "front") {
    order = order.filter((shape) => !ids.has(shape.id)).concat(order.filter((shape) => ids.has(shape.id)));
  } else if (mode === "back") {
    order = order.filter((shape) => ids.has(shape.id)).concat(order.filter((shape) => !ids.has(shape.id)));
  } else if (mode === "forward") {
    for (let index = order.length - 2; index >= 0; index -= 1) {
      if (ids.has(order[index].id) && !ids.has(order[index + 1].id)) {
        const swap = order[index];
        order[index] = order[index + 1];
        order[index + 1] = swap;
      }
    }
  } else {
    for (let index = 1; index < order.length; index += 1) {
      if (ids.has(order[index].id) && !ids.has(order[index - 1].id)) {
        const swap = order[index];
        order[index] = order[index - 1];
        order[index - 1] = swap;
      }
    }
  }
  slots.forEach((slot, index) => {
    shapes[slot] = order[index];
  });
  commitChange(before);
  render();
  const status = {
    forward: "order-forwarded",
    backward: "order-backwarded",
    front: "order-fronted",
    back: "order-backed",
  };
  setStatus(ui(status[mode] || "order-forwarded"));
}

let findCursor = -1;

function findMatches(query) {
  const needle = String(query || "").trim().toLowerCase();
  if (!needle) return [];
  const matches = [];
  state.pages.forEach((page, pageIndex) => {
    for (const shape of page.shapes) {
      if (String(shape.text || "").toLowerCase().includes(needle)) {
        matches.push({ page: pageIndex, kind: "shape", id: shape.id });
      }
    }
    for (const connector of page.connectors) {
      if (String(connector.text || "").toLowerCase().includes(needle)) {
        matches.push({ page: pageIndex, kind: "connector", id: connector.id });
      }
    }
  });
  return matches;
}

function revealPoint(x, y) {
  const rect = svg.getBoundingClientRect();
  const sx = state.view.x + x * state.view.scale;
  const sy = state.view.y + y * state.view.scale;
  const margin = 48;
  if (sx < margin || sy < margin || sx > rect.width - margin || sy > rect.height - margin) {
    state.view.x = rect.width / 2 - x * state.view.scale;
    state.view.y = rect.height / 2 - y * state.view.scale;
  }
}

function jumpToMatch(step) {
  const input = document.getElementById("find-text");
  const query = input ? input.value : "";
  if (!String(query).trim()) {
    findCursor = -1;
    setStatus(ui("find-empty"));
    return;
  }
  const matches = findMatches(query);
  if (!matches.length) {
    findCursor = -1;
    setStatus(ui("find-none"));
    return;
  }
  if (findCursor < 0) findCursor = step < 0 ? matches.length - 1 : 0;
  else findCursor = (findCursor + step + matches.length) % matches.length;
  const match = matches[findCursor];
  if (match.page !== state.page) showPage(match.page);
  let point = { x: 0, y: 0 };
  if (match.kind === "shape") {
    selectShapes([match.id]);
    const shape = getShape(match.id);
    if (shape) point = shapeCenter(shape);
  } else {
    state.selection = { kind: "connector", id: match.id };
    const connector = getConnector(match.id);
    const points = connector ? connectorPoints(connector) : null;
    point = points && points.length ? midpoint(points) : point;
  }
  revealPoint(point.x, point.y);
  render();
  setStatus(ui("find-hit", { n: findCursor + 1, total: matches.length }));
}

function alignLeft() {
  alignSelection("left");
}

function spaceEven() {
  const shapes = selectedShapeIds().map(getShape).filter(Boolean);
  if (shapes.length < 2) {
    setStatus(ui("space-none"));
    return;
  }
  const spanX = Math.max(...shapes.map((shape) => shape.x + shape.w / 2)) - Math.min(...shapes.map((shape) => shape.x + shape.w / 2));
  const spanY = Math.max(...shapes.map((shape) => shape.y + shape.h / 2)) - Math.min(...shapes.map((shape) => shape.y + shape.h / 2));
  const horizontal = spanX >= spanY;
  const sorted = [...shapes].sort((a, b) => horizontal
    ? (a.x + a.w / 2) - (b.x + b.w / 2)
    : (a.y + a.h / 2) - (b.y + b.h / 2));
  const start = horizontal ? sorted[0].x + sorted[0].w / 2 : sorted[0].y + sorted[0].h / 2;
  const end = horizontal
    ? sorted[sorted.length - 1].x + sorted[sorted.length - 1].w / 2
    : sorted[sorted.length - 1].y + sorted[sorted.length - 1].h / 2;
  const before = serialize();
  sorted.forEach((shape, index) => {
    const at = start + (end - start) * (sorted.length === 1 ? 0 : index / (sorted.length - 1));
    if (horizontal) shape.x = maybeSnap(at - shape.w / 2);
    else shape.y = maybeSnap(at - shape.h / 2);
  });
  if (!commitChange(before)) {
    setStatus(ui("already-spaced"));
    return;
  }
  render();
  setStatus(horizontal ? ui("spaced-across") : ui("spaced-down"));
}

function dropDraft() {
  try {
    localStorage.removeItem("misio-draft");
  } catch (error) {
    // The page still opens when storage cannot be changed.
  }
}

function persistDraft() {
  try {
    const empty = state.pages.every((page) => !page.shapes.length && !page.connectors.length && !page.background);
    if (empty) {
      localStorage.removeItem("misio-draft");
      return;
    }
    localStorage.setItem("misio-draft", JSON.stringify({
      text: serialize(),
      saved: state.savedSnapshot,
    }));
  } catch (error) {
    // The drawing still works if the browser refuses storage.
  }
}

function restoreDraft() {
  let raw = "";
  try {
    raw = localStorage.getItem("misio-draft") || "";
  } catch (error) {
    return;
  }
  if (!raw) return;
  let data;
  try {
    data = JSON.parse(raw);
  } catch (error) {
    dropDraft();
    setStatus(ui("bad-file"));
    return;
  }
  if (!data || typeof data.text !== "string") {
    dropDraft();
    setStatus(ui("bad-file"));
    return;
  }
  try {
    if (!openText(data.text)) {
      dropDraft();
      return;
    }
  } catch (error) {
    dropDraft();
    setStatus(ui("bad-file"));
    reportClientError(error && error.message, "restore-draft");
    return;
  }
  state.past = [];
  state.future = [];
  if (typeof data.saved === "string") state.savedSnapshot = data.saved;
  persistDraft();
  updateChrome();
  setStatus(ui("restored"));
}

function snapshotOf(text) {
  try {
    const data = JSON.parse(text);
    return data && typeof data === "object" ? data : null;
  } catch (error) {
    return null;
  }
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;" }[ch]));
}

function diagramTitle() {
  const text = state.doc.shapes.find((shape) => shape.type === "text" && String(shape.text || "").trim());
  if (!text) return "Misio";
  return String(text.text).split("\n")[0].trim() || "Misio";
}

function exportPdf() {
  if (state.editor) closeEditor(true);
  const pages = pagesToExport();
  if (!pages.length) {
    setStatus(ui("export-none"));
    return;
  }
  let frame = document.getElementById("print-frame");
  if (!frame) {
    frame = document.createElement("iframe");
    frame.id = "print-frame";
    frame.setAttribute("title", "Print");
    frame.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0";
    document.body.appendChild(frame);
  }
  const doc = frame.contentDocument;
  if (!doc) {
    setStatus(ui("pdf-failed"));
    return;
  }
  try {
  const sections = pages.map((page, index) => {
    const title = escapeHtml(exportHeading(page, index));
    const svg = exportSvgString(page).replace(/^<\?xml[^>]*>\s*/, "");
    const last = index === pages.length - 1 ? " sheet-last" : "";
    return `<section class="sheet${last}"><h1>${title}</h1>${svg}</section>`;
  }).join("");
  doc.open();
  const pdfTitle = escapeHtml(fileStem());
  doc.write(`<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>${pdfTitle}</title><style>
    @page { size: A3 landscape; margin: 12mm; }
    html, body { margin: 0; background: #fff; color: #1c1915; font-family: "Segoe UI", "Helvetica Neue", sans-serif; }
    .sheet { break-after: page; }
    .sheet-last { break-after: auto; }
    h1 { margin: 0 0 8px; font-size: 18px; font-weight: 600; }
    svg { width: 100%; height: auto; max-height: 250mm; }
  </style></head><body>${sections}<` + `script>window.addEventListener("load", function () { window.print(); });<` + `/script></body></html>`);
  doc.close();
  } catch (error) {
    setStatus(ui("pdf-failed"));
    reportClientError(error && error.message, "export-pdf");
    return;
  }
  setStatus(ui("pdf-ready"));
  noteUse("export-pdf");
  window.setTimeout(() => {
    try {
      if (window.Misio && window.Misio.skipPrint) return;
      frame.contentWindow.focus();
      frame.contentWindow.print();
    } catch (error) {
      setStatus(ui("pdf-failed"));
    }
  }, 50);
}

function mastersIn(categoryId, query) {
  return MASTERS.filter((master) => master.category === categoryId && masterMatches(master, query)).map(masterButton);
}

function masterSearchText(master) {
  const bits = [master.name, master.type, labelFor(master.type)];
  const table = window.MisioLang || {};
  for (const lang of Object.values(table)) {
    if (lang && lang[master.type]) bits.push(lang[master.type]);
  }
  return bits.join(" ").toLowerCase();
}

function masterMatches(master, query) {
  if (!query) return true;
  const haystack = masterSearchText(master);
  return query.split(/\s+/).filter(Boolean).every((word) => haystack.includes(word));
}

function buildMasters() {
  const query = shapeSearch.value.trim().toLowerCase();
  const newSymbol = document.getElementById("symbol-new");
  if (newSymbol) {
    newSymbol.hidden = true;
    mastersEl.parentElement.appendChild(newSymbol);
  }
  mastersEl.replaceChildren();
  for (const master of MASTERS) {
    if (master.category && master.category !== "standard") continue;
    if (masterMatches(master, query)) mastersEl.appendChild(masterButton(master));
  }
  const areiSections = window.MisioArei.categories.map((category) => {
    const nodes = mastersIn(category.id, query);
    if (!nodes.length) return null;
    const group = symbolGroup(category.name, nodes, true, category.id);
    if (query) group.open = true;
    return group;
  }).filter(Boolean);
  if (areiSections.length) {
    const arei = symbolGroup("AREI", areiSections, false, "arei");
    if (query) arei.open = true;
    mastersEl.appendChild(arei);
  }
  for (const pack of [window.MisioNetwork, window.MisioVehicle, window.MisioAir, window.MisioWater]) {
    for (const category of pack.categories) {
      const nodes = mastersIn(category.id, query);
      if (!nodes.length) continue;
      const group = symbolGroup(category.name, nodes, false, category.id);
      if (query) group.open = true;
      mastersEl.appendChild(group);
    }
  }
  const customNodes = customMasters()
    .filter((master) => masterMatches(master, query))
    .map(customMasterRow);
  const newSymbolWords = (newSymbol ? newSymbol.textContent : "").trim().toLowerCase();
  const showNewSymbol = !query || query.split(/\s+/).filter(Boolean).every((word) => newSymbolWords.includes(word));
  if (customNodes.length || showNewSymbol) {
    const custom = symbolGroup(ui("custom-symbols"), customNodes, false, "custom");
    if (showNewSymbol && newSymbol) {
      newSymbol.hidden = false;
      custom.querySelector(".symbol-group-items").appendChild(newSymbol);
    }
    custom.open = true;
    mastersEl.appendChild(custom);
  }
  if (!mastersEl.children.length) {
    const empty = document.createElement("p");
    empty.className = "hint";
    empty.dataset.ui = "no-match";
    empty.textContent = ui("no-match");
    mastersEl.appendChild(empty);
  }
}

function isTypingTarget(target) {
  if (!target) return false;
  const tag = target.tagName;
  return tag === "TEXTAREA" || tag === "INPUT" || tag === "SELECT" || tag === "BUTTON" || target.getAttribute("role") === "button";
}

function onKeyDown(event) {
  if (document.getElementById("symbol-dialog").open) {
    onSymbolKey(event);
    return;
  }
  if (event.key === "Control" || event.key === "Shift" || event.key === "Meta") heldKeys.add(event.key);
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
    event.preventDefault();
    saveDoc();
    return;
  }
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "f" && !event.shiftKey) {
    event.preventDefault();
    const input = document.getElementById("find-text");
    input.focus();
    input.select();
    return;
  }
  if ((event.ctrlKey || event.metaKey) && event.shiftKey && event.key.toLowerCase() === "l") {
    event.preventDefault();
    arrangeDiagram();
    return;
  }
  if (event.target === textarea) return;
  const field = event.target && (event.target.tagName === "INPUT" || event.target.tagName === "SELECT");
  if (event.key === "F2" && !field) {
    event.preventDefault();
    beginRename(state.page);
    return;
  }
  if ((event.ctrlKey || event.metaKey) && event.shiftKey && event.key.toLowerCase() === "c" && !field) {
    event.preventDefault();
    copyFormat(false);
    return;
  }
  if ((event.ctrlKey || event.metaKey) && event.shiftKey && event.key.toLowerCase() === "v" && !field) {
    event.preventDefault();
    pasteFormat();
    return;
  }
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "c" && !field) {
    event.preventDefault();
    copySelection();
    return;
  }
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "v" && !field) {
    event.preventDefault();
    pasteClipboard();
    return;
  }
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "d" && !field) {
    event.preventDefault();
    duplicateSelection();
    return;
  }
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "z" && !event.shiftKey) {
    event.preventDefault();
    undo();
    return;
  }
  if ((event.ctrlKey || event.metaKey) && (event.key.toLowerCase() === "y" || (event.shiftKey && event.key.toLowerCase() === "z"))) {
    event.preventDefault();
    redo();
    return;
  }
  if (isTypingTarget(event.target)) {
    if (event.code === "Space") state.spaceDown = false;
    return;
  }
  if (event.key === "F3") {
    event.preventDefault();
    jumpToMatch(event.shiftKey ? -1 : 1);
    return;
  }
  if (event.code === "Space") {
    event.preventDefault();
    state.spaceDown = true;
    return;
  }
  if (event.key === "Delete" || event.key === "Backspace") {
    event.preventDefault();
    deleteSelection();
    return;
  }
  if (event.key === "Escape") {
    if (state.format && state.format.armed) {
      state.format.armed = false;
      render();
      setStatus(ui("format-cancelled"));
      return;
    }
    hideConfirm();
    state.selection = null;
    render();
    return;
  }
  if (event.key === "v" || event.key === "V") {
    setTool("select");
    return;
  }
  if (event.key === "c" || event.key === "C") {
    if (event.ctrlKey || event.metaKey) return;
    setTool("connect");
    return;
  }
  if (event.key === "b" || event.key === "B") {
    setTool("bus");
    return;
  }
  if (event.key === "l" || event.key === "L") {
    if (event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    addLane(event.shiftKey ? "column" : "row");
    return;
  }
  if (event.key === "r" || event.key === "R") {
    if (event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    rotateSelection(!event.shiftKey);
    return;
  }
  const step = state.snap ? GRID : 1;
  if (event.key === "ArrowLeft") { event.preventDefault(); nudge(-step, 0); }
  else if (event.key === "ArrowRight") { event.preventDefault(); nudge(step, 0); }
  else if (event.key === "ArrowUp") { event.preventDefault(); nudge(0, -step); }
  else if (event.key === "ArrowDown") { event.preventDefault(); nudge(0, step); }
}

function onDoubleClick(event) {
  if (event.target === textarea || modifierHeld(event)) return;
  const world = clientToWorld(event.clientX, event.clientY);
  const shape = hitShape(world);
  if (shape) {
    if (shape.type === "offpage" && jumpFromOffpage(shape)) return;
    openEditor("shape", shape.id);
    return;
  }
  const connector = hitConnector(world);
  if (connector) openEditor("connector", connector.id);
}

selectButton.addEventListener("click", () => setTool("select"));
connectButton.addEventListener("click", () => setTool("connect"));
busButton.addEventListener("click", () => setTool("bus"));
endsSelect.addEventListener("change", () => applyConnectorEnds(endsSelect.value));
document.getElementById("align-left").addEventListener("click", () => alignSelection("left"));
document.getElementById("align-center").addEventListener("click", () => alignSelection("center"));
document.getElementById("align-right").addEventListener("click", () => alignSelection("right"));
document.getElementById("align-top").addEventListener("click", () => alignSelection("top"));
document.getElementById("align-middle").addEventListener("click", () => alignSelection("middle"));
document.getElementById("align-bottom").addEventListener("click", () => alignSelection("bottom"));
document.getElementById("same-width").addEventListener("click", () => matchSize("w"));
document.getElementById("same-height").addEventListener("click", () => matchSize("h"));
document.getElementById("order-forward").addEventListener("click", () => restack("forward"));
document.getElementById("order-backward").addEventListener("click", () => restack("backward"));
document.getElementById("order-front").addEventListener("click", () => restack("front"));
document.getElementById("order-back").addEventListener("click", () => restack("back"));
document.getElementById("space-even").addEventListener("click", spaceEven);
document.getElementById("snap").addEventListener("click", () => setSnap(!state.snap, true));
document.getElementById("rotate").addEventListener("click", (event) => rotateSelection(!event.shiftKey));
let formatClickTimer = 0;
formatButton.addEventListener("click", () => {
  if (formatClickTimer) return;
  formatClickTimer = setTimeout(() => {
    formatClickTimer = 0;
    if (state.format && state.format.armed) {
      state.format.armed = false;
      render();
      setStatus(ui("format-cancelled"));
      return;
    }
    copyFormat(false);
  }, 220);
});
formatButton.addEventListener("dblclick", (event) => {
  event.preventDefault();
  clearTimeout(formatClickTimer);
  formatClickTimer = 0;
  copyFormat(true);
});
setSnap(state.snap, false);
document.getElementById("export-pdf").addEventListener("click", exportPdf);
document.getElementById("report").addEventListener("click", () => {
  document.getElementById("report-note").textContent = "";
  document.getElementById("report-dialog").showModal();
  document.getElementById("report-text").focus();
});
document.getElementById("report-cancel").addEventListener("click", () => {
  document.getElementById("report-dialog").close();
});
document.getElementById("report-form").addEventListener("submit", sendReport);

async function sendReport(event) {
  event.preventDefault();
  const note = document.getElementById("report-note");
  note.textContent = "";
  const payload = {
    kind: document.getElementById("report-kind").value,
    name: document.getElementById("report-name").value,
    text: document.getElementById("report-text").value,
  };
  try {
    const response = await fetch("/api/reports", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (!response.ok) {
      let code = "";
      try {
        code = (await response.json()).error || "";
      } catch (error) {
        code = "";
      }
      note.textContent = ui(code === "store" ? "report-store" : "report-failed");
      return;
    }
    document.getElementById("report-text").value = "";
    document.getElementById("report-name").value = "";
    document.getElementById("report-dialog").close();
    setStatus(ui("report-sent"));
  } catch (error) {
    note.textContent = ui("report-failed");
  }
}
shapeSearch.addEventListener("input", () => buildMasters());
undoButton.addEventListener("click", undo);
redoButton.addEventListener("click", redo);
document.getElementById("arrange").addEventListener("click", arrangeDiagram);
document.getElementById("lane").addEventListener("click", (event) => addLane(event.shiftKey ? "column" : "row"));
for (const swatch of laneSwatches) {
  swatch.addEventListener("click", () => {
    const before = serialize();
    if (!paintSelectedLanes(swatch.dataset.color)) return;
    commitChange(before);
    render();
    setStatus(ui("lane-colored"));
  });
}
function finishLaneColor() {
  if (colorBefore == null) return;
  const before = colorBefore;
  colorBefore = null;
  if (commitChange(before)) setStatus(ui("lane-colored"));
  else updateChrome();
}
laneColorInput.addEventListener("input", () => {
  if (colorBefore == null) colorBefore = serialize();
  if (paintSelectedLanes(laneColorInput.value)) render();
});
laneColorInput.addEventListener("change", finishLaneColor);
laneColorInput.addEventListener("blur", finishLaneColor);
for (const swatch of connectorSwatches) {
  swatch.addEventListener("click", () => {
    const before = serialize();
    if (!paintSelectedConnector(swatch.dataset.color)) return;
    commitChange(before);
    render();
    setStatus(ui("connector-colored"));
  });
}
function finishConnectorColor() {
  if (colorBefore == null) return;
  const before = colorBefore;
  colorBefore = null;
  if (commitChange(before)) setStatus(ui("connector-colored"));
  else updateChrome();
}
connectorColorInput.addEventListener("input", () => {
  if (colorBefore == null) colorBefore = serialize();
  if (paintSelectedConnector(connectorColorInput.value)) render();
});
connectorColorInput.addEventListener("change", finishConnectorColor);
connectorColorInput.addEventListener("blur", finishConnectorColor);
for (const swatch of connectorInkSwatches) {
  swatch.addEventListener("click", () => {
    const before = serialize();
    if (!paintSelectedConnectorInk(swatch.dataset.color)) return;
    commitChange(before);
    render();
    setStatus(ui("connector-labeled"));
  });
}
function finishConnectorInk() {
  if (colorBefore == null) return;
  const before = colorBefore;
  colorBefore = null;
  if (commitChange(before)) setStatus(ui("connector-labeled"));
  else updateChrome();
}
if (connectorInkInput) {
  connectorInkInput.addEventListener("input", () => {
    if (colorBefore == null) colorBefore = serialize();
    if (paintSelectedConnectorInk(connectorInkInput.value)) render();
  });
  connectorInkInput.addEventListener("change", finishConnectorInk);
  connectorInkInput.addEventListener("blur", finishConnectorInk);
}
for (const swatch of shapeSwatches) {
  swatch.addEventListener("click", () => {
    const before = serialize();
    if (!paintSelectedShapeFill(swatch.dataset.color)) return;
    commitChange(before);
    render();
    setStatus(ui("shape-colored"));
  });
}
function finishShapeFill() {
  if (colorBefore == null) return;
  const before = colorBefore;
  colorBefore = null;
  if (commitChange(before)) setStatus(ui("shape-colored"));
  else updateChrome();
}
shapeFillInput.addEventListener("input", () => {
  if (colorBefore == null) colorBefore = serialize();
  if (paintSelectedShapeFill(shapeFillInput.value)) render();
});
shapeFillInput.addEventListener("change", finishShapeFill);
shapeFillInput.addEventListener("blur", finishShapeFill);
for (const swatch of lineSwatches) {
  swatch.addEventListener("click", () => {
    const before = serialize();
    if (!paintSelectedShapeLine(swatch.dataset.color)) return;
    commitChange(before);
    render();
    setStatus(ui("line-colored"));
  });
}
function finishShapeLine() {
  if (colorBefore == null) return;
  const before = colorBefore;
  colorBefore = null;
  if (commitChange(before)) setStatus(ui("line-colored"));
  else updateChrome();
}
shapeLineInput.addEventListener("input", () => {
  if (colorBefore == null) colorBefore = serialize();
  if (paintSelectedShapeLine(shapeLineInput.value)) render();
});
shapeLineInput.addEventListener("change", finishShapeLine);
shapeLineInput.addEventListener("blur", finishShapeLine);
for (const step of document.querySelectorAll(".stroke-step")) {
  step.addEventListener("click", () => {
    const before = serialize();
    if (!paintSelectedLineWeight(step.dataset.weight)) return;
    commitChange(before);
    render();
    setStatus(ui("stroke-set"));
  });
}
for (const button of decisionSideButtons) {
  button.addEventListener("click", () => {
    const shapes = selectedColorShapes().filter((shape) => shape.type === "decision");
    if (!shapes.length) return;
    const before = serialize();
    let changed = false;
    for (const shape of shapes) changed = setDecisionNoSide(shape, button.dataset.side) || changed;
    if (!changed || !commitChange(before)) return;
    render();
    setStatus(ui(button.dataset.side === "left" ? "no-side-left-set" : "no-side-right-set"));
  });
}
for (const dashButton of document.querySelectorAll(".stroke-dash")) {
  dashButton.addEventListener("click", () => {
    if (!selectedColorShapes().length && !selectedConnector()) return;
    const before = serialize();
    const enable = toggleSelectedLineDash();
    if (!commitChange(before)) return;
    render();
    setStatus(ui(enable ? "dash-on" : "dash-off"));
  });
}
const findInput = document.getElementById("find-text");
findInput.addEventListener("input", () => {
  findCursor = -1;
});
findInput.addEventListener("keydown", (event) => {
  if (event.key === "Enter") {
    event.preventDefault();
    jumpToMatch(event.shiftKey ? -1 : 1);
  } else if (event.key === "F3") {
    event.preventDefault();
    jumpToMatch(event.shiftKey ? -1 : 1);
  }
});
document.getElementById("find-next").addEventListener("click", () => jumpToMatch(1));
document.getElementById("find-prev").addEventListener("click", () => jumpToMatch(-1));
for (const swatch of textSwatches) {
  swatch.addEventListener("click", () => {
    const before = serialize();
    if (!paintSelectedShapeInk(swatch.dataset.color)) return;
    commitChange(before);
    render();
    setStatus(ui("text-colored"));
  });
}
function finishShapeInk() {
  if (colorBefore == null) return;
  const before = colorBefore;
  colorBefore = null;
  if (commitChange(before)) setStatus(ui("text-colored"));
  else updateChrome();
}
shapeInkInput.addEventListener("input", () => {
  if (colorBefore == null) colorBefore = serialize();
  if (paintSelectedShapeInk(shapeInkInput.value)) render();
});
shapeInkInput.addEventListener("change", finishShapeInk);
shapeInkInput.addEventListener("blur", finishShapeInk);
document.getElementById("legend").addEventListener("click", addLegend);

function pageImageHref(canvas) {
  const context = canvas.getContext("2d");
  const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
  let transparent = false;
  for (let index = 3; index < pixels.length; index += 32) {
    if (pixels[index] < 250) {
      transparent = true;
      break;
    }
  }
  if (transparent) {
    const png = canvas.toDataURL("image/png");
    if (png.length <= 1200000) return png;
    context.globalCompositeOperation = "destination-over";
    context.fillStyle = "#fffcf7";
    context.fillRect(0, 0, canvas.width, canvas.height);
  }
  let quality = 0.82;
  let href = canvas.toDataURL("image/jpeg", quality);
  while (href.length > 1200000 && quality > 0.4) {
    quality -= 0.12;
    href = canvas.toDataURL("image/jpeg", quality);
  }
  return href.length <= 1200000 ? href : "";
}

function readPageImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      URL.revokeObjectURL(url);
      const longest = Math.max(image.width, image.height);
      const scale = longest > 1400 ? 1400 / longest : 1;
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(image.width * scale));
      canvas.height = Math.max(1, Math.round(image.height * scale));
      canvas.getContext("2d").drawImage(image, 0, 0, canvas.width, canvas.height);
      const href = pageImageHref(canvas);
      if (!href) {
        reject(new Error("large"));
        return;
      }
      resolve({ href, pixelW: canvas.width, pixelH: canvas.height });
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("decode"));
    };
    image.src = url;
  });
}

function placePageBackground(pixelW, pixelH) {
  const aspect = pixelW / pixelH;
  const long = 480;
  const w = aspect >= 1 ? long : long * aspect;
  const h = aspect >= 1 ? long / aspect : long;
  const center = viewCenter();
  return {
    x: maybeSnap(center.x - w / 2),
    y: maybeSnap(center.y - h / 2),
    w: Math.max(40, Math.round(w)),
    h: Math.max(40, Math.round(h)),
  };
}

function choosePageBackground(file) {
  readPageImage(file)
    .then((image) => {
      const before = serialize();
      const current = state.doc.background;
      const box = current
        ? { x: current.x, y: current.y, w: current.w, h: current.h }
        : placePageBackground(image.pixelW, image.pixelH);
      const background = { href: image.href, ...box };
      if (current && shapeAngle(current)) background.rotation = shapeAngle(current);
      state.doc.background = background;
      state.selection = { kind: "background" };
      commitChange(before);
      render();
      setStatus(ui("background-added"));
    })
    .catch(() => setStatus(ui("background-failed")));
}

document.getElementById("background").addEventListener("click", () => {
  document.getElementById("background-file").click();
});
document.getElementById("background-file").addEventListener("change", (event) => {
  const file = event.target.files && event.target.files[0];
  event.target.value = "";
  if (file) choosePageBackground(file);
});
document.getElementById("fit").addEventListener("click", fitView);
document.getElementById("zoom-in").addEventListener("click", () => {
  const rect = svg.getBoundingClientRect();
  zoomAt(rect.left + rect.width / 2, rect.top + rect.height / 2, state.view.scale * 1.1);
});
document.getElementById("zoom-out").addEventListener("click", () => {
  const rect = svg.getBoundingClientRect();
  zoomAt(rect.left + rect.width / 2, rect.top + rect.height / 2, state.view.scale / 1.1);
});
document.getElementById("new-doc").addEventListener("click", () => {
  if (state.editor) closeEditor(true);
  if (!state.doc.shapes.length && !state.doc.connectors.length && !state.doc.background) return;
  confirmBar.hidden = false;
});
document.getElementById("confirm-yes").addEventListener("click", clearDoc);
document.getElementById("confirm-no").addEventListener("click", hideConfirm);
document.getElementById("open-doc").addEventListener("click", () => fileInput.click());
saveButton.addEventListener("click", saveDoc);
const visioInput = document.getElementById("visio-input");
document.getElementById("import-visio").addEventListener("click", () => visioInput.click());
document.getElementById("export-visio").addEventListener("click", () => {
  exportVisio().catch(() => setStatus(ui("bad-visio")));
});
visioInput.addEventListener("change", () => {
  const file = visioInput.files && visioInput.files[0];
  visioInput.value = "";
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    importVisio(reader.result).then((ok) => {
      if (ok) rememberFileName(file.name);
    }).catch(() => setStatus(ui("bad-visio")));
  };
  reader.onerror = () => setStatus(ui("file-unreadable"));
  reader.readAsArrayBuffer(file);
});
document.getElementById("export-svg").addEventListener("click", exportSvg);
fileInput.addEventListener("change", () => {
  const file = fileInput.files && fileInput.files[0];
  fileInput.value = "";
  if (!file) return;
  const reader = new FileReader();
  reader.onerror = () => setStatus(ui("file-unreadable"));
  if (/\.vsdx$/i.test(file.name)) {
    reader.onload = () => {
      importVisio(reader.result).then((ok) => {
        if (ok) rememberFileName(file.name);
      }).catch(() => setStatus(ui("bad-visio")));
    };
    reader.readAsArrayBuffer(file);
    return;
  }
  reader.onload = () => {
    if (openText(String(reader.result || ""))) rememberFileName(file.name);
  };
  reader.readAsText(file);
});

wrap.addEventListener("dragover", (event) => {
  const types = [...event.dataTransfer.types];
  if (!types.includes("application/x-misio-shape") && !types.includes("application/x-misio-port")) return;
  event.preventDefault();
  event.dataTransfer.dropEffect = "copy";
});
wrap.addEventListener("drop", (event) => {
  const portData = event.dataTransfer.getData("application/x-misio-port");
  if (portData) {
    event.preventDefault();
    const [fromId, fromPort] = portData.split(":");
    const point = clientToWorld(event.clientX, event.clientY);
    state.gesture = null;
    nativePortDrag = false;
    if (knownPort(fromPort) && getShape(fromId)) {
      const before = serialize();
      if (addConnector(fromId, fromPort, resolveTarget(fromId, point))) commitChange(before);
    }
    render();
    return;
  }
  const type = event.dataTransfer.getData("application/x-misio-shape");
  const master = masterByType(type);
  if (!master) return;
  event.preventDefault();
  addShape(master, clientToWorld(event.clientX, event.clientY));
});
wrap.addEventListener("dragend", () => {
  if (!nativePortDrag) return;
  nativePortDrag = false;
  if (state.gesture && state.gesture.type === "connect") {
    state.gesture = null;
    state.hover = null;
    render();
  }
});
wrap.addEventListener("pointerdown", onPointerDown);
wrap.addEventListener("pointermove", onPointerMove);
wrap.addEventListener("pointerup", onPointerUp);
wrap.addEventListener("pointercancel", (event) => {
  editOnUp = null;
  const gesture = state.gesture;
  if (gesture && gesture.background && state.doc.background) {
    const snapshot = snapshotOf(gesture.before);
    if (snapshot) state.doc.background = sanitizeBackground(snapshot.background);
  } else if (gesture && (gesture.type === "move" || gesture.type === "resize")) {
    const shape = getShape(gesture.id);
    if (shape && gesture.type === "resize") {
      shape.x = gesture.origin.x;
      shape.y = gesture.origin.y;
      shape.w = gesture.origin.w;
      shape.h = gesture.origin.h;
      delete shape.origin;
    }
    if (shape && gesture.type === "move") {
      const snapshot = snapshotOf(gesture.before);
      const original = snapshot && snapshot.shapes.find((item) => item.id === shape.id);
      if (original) {
        shape.x = original.x;
        shape.y = original.y;
      }
    }
  } else if (gesture && (gesture.type === "bend" || gesture.type === "rewire")) {
    const snapshot = snapshotOf(gesture.before);
    const original = snapshot && (snapshot.connectors || []).find((item) => String(item.id) === String(gesture.id));
    const connector = getConnector(gesture.id);
    if (connector && original) {
      connector.fromId = String(original.fromId);
      connector.fromPort = original.fromPort;
      connector.toId = String(original.toId);
      connector.toPort = original.toPort;
      const elbows = sanitizeElbows(original.elbows);
      if (elbows.length) connector.elbows = elbows;
      else delete connector.elbows;
      const bend = sanitizeBend(original.bend);
      if (bend) connector.bend = bend;
      else delete connector.bend;
    }
  }
  state.gesture = null;
  state.hover = null;
  if (wrap.hasPointerCapture(event.pointerId)) wrap.releasePointerCapture(event.pointerId);
  render();
});
wrap.addEventListener("dblclick", onDoubleClick);
wrap.addEventListener("wheel", onWheel, { passive: false });
window.addEventListener("keydown", onKeyDown);
window.addEventListener("keyup", (event) => {
  if (event.key === "Control" || event.key === "Shift" || event.key === "Meta") heldKeys.delete(event.key);
  if (event.code === "Space") state.spaceDown = false;
});
window.addEventListener("blur", () => heldKeys.clear());
textarea.addEventListener("blur", () => closeEditor(true));
textarea.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    event.preventDefault();
    textarea.value = state.editor ? state.editor.original : textarea.value;
    closeEditor(false);
  } else if (event.key === "Enter" && !event.shiftKey) {
    event.preventDefault();
    textarea.blur();
  }
});
window.addEventListener("beforeunload", (event) => {
  if (serialize() !== state.savedSnapshot) {
    event.preventDefault();
    event.returnValue = "";
  }
});

function applyLanguage(lang) {
  const next = lang === "nl" || lang === "fr" ? lang : "en";
  state.lang = next;
  document.documentElement.lang = next;
  const select = document.getElementById("lang");
  if (select && select.value !== next) select.value = next;
  for (const node of document.querySelectorAll("[data-ui]")) {
    node.textContent = ui(node.dataset.ui);
  }
  for (const node of document.querySelectorAll("[data-ui-title]")) {
    if (node.classList.contains("icon-btn")) node.removeAttribute("title");
    else node.title = ui(node.dataset.uiTitle);
  }
  for (const node of document.querySelectorAll("[data-ui-label]")) {
    node.setAttribute("aria-label", ui(node.dataset.uiLabel));
  }
  for (const node of document.querySelectorAll("[data-ui-placeholder]")) {
    node.setAttribute("placeholder", ui(node.dataset.uiPlaceholder));
  }
  for (const node of document.querySelectorAll("[data-lang]")) {
    node.textContent = labelFor(node.dataset.lang);
  }
  for (const button of mastersEl.querySelectorAll(".master")) {
    button.title = labelFor(button.dataset.type);
  }
  try {
    localStorage.setItem("misio-lang", next);
  } catch (error) {
    // The page still switches language if storage is blocked.
  }
  render();
}

let symbolTool = "line";
let symbolStrokes = [];
let padPorts = [];
let symbolDrag = null;
let symbolTextEdit = null;
let symbolSnap = true;
let symbolExtent = 40;
let symbolView = { x: 0, y: 0, size: 40 };
let symbolFill = false;
let symbolWeight = 1;
let symbolChain = null;
let symbolSelected = -1;
let symbolUndo = [];
let symbolRedo = [];
let symbolTextSize = 7;
let symbolImage = null;
let symbolImageOn = false;

function customMasters() {
  return customLibrary.map((symbol) => {
    const extent = symbol.extent || 40;
    const placed = Math.round(extent * 2);
    return {
      type: `custom-${symbol.id}`,
      category: "custom",
      name: symbol.name,
      w: placed,
      h: placed,
      text: "",
      symbol: {
        name: symbol.name,
        extent,
        strokes: symbol.strokes,
        ports: symbol.ports,
        ...(symbol.image ? { image: symbol.image } : {}),
      },
    };
  });
}

function customMasterRow(master) {
  const row = document.createElement("div");
  row.className = "custom-row";
  row.appendChild(masterButton(master));
  if (!symbolAdmin) return row;
  const remove = document.createElement("button");
  remove.type = "button";
  remove.className = "custom-remove";
  remove.dataset.ui = "symbol-remove";
  remove.textContent = ui("symbol-remove");
  remove.addEventListener("click", () => removeCustomSymbol(master));
  row.appendChild(remove);
  return row;
}

function loadCustomSymbols() {
  const symbols = fetch("/api/symbols")
    .then((response) => (response.ok ? response.json() : { symbols: [] }))
    .catch(() => ({ symbols: [] }));
  const session = fetch("/api/admin/session", { credentials: "same-origin" })
    .then((response) => (response.ok ? response.json() : { ok: false }))
    .catch(() => ({ ok: false }));
  return Promise.all([symbols, session])
    .then(([data, admin]) => {
      symbolAdmin = Boolean(admin && admin.ok);
      const listed = Array.isArray(data.symbols) ? data.symbols : [];
      customLibrary = listed.flatMap((item) => {
        const symbol = sanitizeSymbol(item);
        if (!symbol || !/^[0-9a-f]{16}$/.test(String(item.id || ""))) return [];
        return [{ id: item.id, ...symbol }];
      });
      buildMasters();
    })
    .catch(() => {});
}

function removeCustomSymbol(master) {
  const id = String(master.type || "").slice("custom-".length);
  fetch(`/api/symbols/${id}`, { method: "DELETE", credentials: "same-origin" })
    .then((response) => {
      if (response.status === 401) {
        symbolAdmin = false;
        buildMasters();
        setStatus(ui("symbol-admin"));
        return null;
      }
      if (!response.ok) throw new Error("missing");
      setStatus(ui("symbol-removed"));
      return loadCustomSymbols();
    })
    .catch(() => setStatus(ui("symbol-failed")));
}

function symbolNearestSide(x, y) {
  const sides = [
    ["top", y],
    ["bottom", symbolExtent - y],
    ["left", x],
    ["right", symbolExtent - x],
  ];
  sides.sort((left, right) => left[1] - right[1]);
  return sides[0][0];
}

function symbolStroke(kind, x1, y1, x2, y2) {
  if (kind === "line") return withSymbolStyle(sanitizeStroke({ kind, x1, y1, x2, y2 }, symbolExtent));
  let x = Math.min(x1, x2);
  let y = Math.min(y1, y2);
  let w = Math.abs(x2 - x1);
  let h = Math.abs(y2 - y1);
  if (kind === "circle") {
    const side = Math.min(symbolExtent, Math.max(w, h));
    x = x2 < x1 ? x1 - side : x1;
    y = y2 < y1 ? y1 - side : y1;
    if (x < 0) x = 0;
    if (y < 0) y = 0;
    if (x + side > symbolExtent) x = symbolExtent - side;
    if (y + side > symbolExtent) y = symbolExtent - side;
    w = side;
    h = side;
    kind = "ellipse";
  }
  return withSymbolStyle(sanitizeStroke({ kind, x, y, w, h }, symbolExtent), { fill: symbolFill });
}

function withSymbolStyle(stroke, options = {}) {
  if (!stroke || stroke.kind === "text") return stroke;
  if (symbolWeight === 2) stroke.weight = 2;
  if (options.fill && (stroke.kind === "rect" || stroke.kind === "ellipse")) stroke.fill = true;
  return stroke;
}

function symbolDot(point) {
  const size = 2.4;
  const x = Math.min(symbolExtent - size, Math.max(0, point.x - size / 2));
  const y = Math.min(symbolExtent - size, Math.max(0, point.y - size / 2));
  return withSymbolStyle(sanitizeStroke({ kind: "ellipse", x, y, w: size, h: size, fill: true }, symbolExtent), { fill: true });
}

function symbolGridStep() {
  if (symbolView.size <= 8) return 1;
  if (symbolView.size <= 20) return 2;
  return 10;
}

function symbolSnapshot() {
  return JSON.stringify({ extent: symbolExtent, strokes: symbolStrokes, ports: padPorts, image: symbolImage });
}

function updateSymbolHistoryButtons() {
  const undoButton = document.getElementById("symbol-undo");
  const redoButton = document.getElementById("symbol-redo");
  if (undoButton) undoButton.disabled = symbolUndo.length === 0;
  if (redoButton) redoButton.disabled = symbolRedo.length === 0;
}

function pushSymbolHistory(before) {
  if (!before || before === symbolSnapshot()) return;
  symbolUndo.push(before);
  if (symbolUndo.length > 50) symbolUndo.shift();
  symbolRedo = [];
  updateSymbolHistoryButtons();
}

function applySymbolSnapshot(snap) {
  const data = JSON.parse(snap);
  symbolStrokes = data.strokes;
  padPorts = data.ports;
  symbolExtent = data.extent || 40;
  symbolImage = data.image || null;
  if (!symbolImage) symbolImageOn = false;
  symbolSelected = -1;
  symbolChain = null;
  symbolTextEdit = null;
  const input = symbolTextInput();
  if (input) input.value = "";
  setSymbolView(symbolView.x, symbolView.y, Math.min(symbolView.size, symbolExtent));
  updateSymbolHistoryButtons();
}

function undoSymbol() {
  if (!symbolUndo.length) return;
  const current = symbolSnapshot();
  const previous = symbolUndo.pop();
  symbolRedo.push(current);
  applySymbolSnapshot(previous);
}

function redoSymbol() {
  if (!symbolRedo.length) return;
  const current = symbolSnapshot();
  const next = symbolRedo.pop();
  symbolUndo.push(current);
  applySymbolSnapshot(next);
}

function onSymbolKey(event) {
  const typing = event.target && (event.target.id === "symbol-name" || event.target.id === "symbol-text-input");
  const key = event.key.toLowerCase();
  if ((event.ctrlKey || event.metaKey) && key === "z" && !event.shiftKey) {
    if (typing) return;
    event.preventDefault();
    undoSymbol();
    return;
  }
  if ((event.ctrlKey || event.metaKey) && (key === "y" || (event.shiftKey && key === "z"))) {
    if (typing) return;
    event.preventDefault();
    redoSymbol();
    return;
  }
  if (typing) return;
  if ((event.key === "Delete" || event.key === "Backspace") && symbolImageOn) {
    event.preventDefault();
    clearSymbolImage();
    return;
  }
  if ((event.key === "Delete" || event.key === "Backspace") && symbolSelected >= 0) {
    event.preventDefault();
    deleteSelectedSymbolStroke();
    return;
  }
  if (event.key === "Enter" && symbolChain) {
    event.preventDefault();
    finishSymbolChain();
  }
}

function deleteSelectedSymbolStroke() {
  if (symbolSelected < 0 || !symbolStrokes[symbolSelected]) return;
  const before = symbolSnapshot();
  symbolStrokes.splice(symbolSelected, 1);
  symbolSelected = -1;
  pushSymbolHistory(before);
  renderSymbolPad();
}

function strokePoints(stroke) {
  if (stroke.kind === "line") return [{ x: stroke.x1, y: stroke.y1 }, { x: stroke.x2, y: stroke.y2 }];
  if (stroke.kind === "polyline") return stroke.points;
  if (stroke.kind === "text") return [{ x: stroke.x, y: stroke.y }];
  return [{ x: stroke.x, y: stroke.y }, { x: stroke.x + stroke.w, y: stroke.y + stroke.h }];
}

function roundSymbol(value) {
  return Math.round(Math.min(symbolExtent, Math.max(0, value)) * 100) / 100;
}

function shiftStroke(stroke, dx, dy) {
  if (stroke.kind === "line") {
    stroke.x1 = roundSymbol(stroke.x1 + dx);
    stroke.y1 = roundSymbol(stroke.y1 + dy);
    stroke.x2 = roundSymbol(stroke.x2 + dx);
    stroke.y2 = roundSymbol(stroke.y2 + dy);
    return;
  }
  if (stroke.kind === "polyline") {
    stroke.points.forEach((point) => {
      point.x = roundSymbol(point.x + dx);
      point.y = roundSymbol(point.y + dy);
    });
    return;
  }
  if (stroke.kind === "text") {
    stroke.x = roundSymbol(stroke.x + dx);
    stroke.y = roundSymbol(stroke.y + dy);
    return;
  }
  stroke.x = roundSymbol(stroke.x + dx);
  stroke.y = roundSymbol(stroke.y + dy);
}

function placeStroke(origin, dx, dy) {
  const stroke = JSON.parse(JSON.stringify(origin));
  const points = strokePoints(stroke);
  let minX = symbolExtent;
  let minY = symbolExtent;
  let maxX = 0;
  let maxY = 0;
  for (const point of points) {
    minX = Math.min(minX, point.x);
    minY = Math.min(minY, point.y);
    maxX = Math.max(maxX, point.x);
    maxY = Math.max(maxY, point.y);
  }
  shiftStroke(
    stroke,
    Math.min(symbolExtent - maxX, Math.max(-minX, dx)),
    Math.min(symbolExtent - maxY, Math.max(-minY, dy)),
  );
  return stroke;
}

function strokeDistance(stroke, point) {
  if (stroke.kind === "text") {
    const half = Math.max(stroke.text.length * stroke.size * 0.32, 1.2);
    if (Math.abs(point.x - stroke.x) <= half && Math.abs(point.y - stroke.y) <= Math.max(stroke.size, 1.2)) {
      return Math.hypot(point.x - stroke.x, point.y - stroke.y);
    }
    return Infinity;
  }
  if (stroke.kind === "line") {
    return pointSegmentDistance(point.x, point.y, stroke.x1, stroke.y1, stroke.x2, stroke.y2);
  }
  if (stroke.kind === "polyline") {
    const points = stroke.points || [];
    let best = Infinity;
    for (let index = 1; index < points.length; index += 1) {
      best = Math.min(best, pointSegmentDistance(point.x, point.y, points[index - 1].x, points[index - 1].y, points[index].x, points[index].y));
    }
    if (stroke.closed && points.length > 2) {
      const last = points[points.length - 1];
      best = Math.min(best, pointSegmentDistance(point.x, point.y, last.x, last.y, points[0].x, points[0].y));
    }
    return best;
  }
  if (stroke.kind === "ellipse") {
    const cx = stroke.x + stroke.w / 2;
    const cy = stroke.y + stroke.h / 2;
    const rx = stroke.w / 2;
    const ry = stroke.h / 2;
    if (stroke.fill && rx > 0 && ry > 0) {
      const nx = (point.x - cx) / rx;
      const ny = (point.y - cy) / ry;
      if (nx * nx + ny * ny <= 1) return 0;
    }
    const onEllipse = nearestOnEllipse(point.x, point.y, cx, cy, rx, ry);
    return Math.hypot(point.x - onEllipse.x, point.y - onEllipse.y);
  }
  if (stroke.fill && point.x >= stroke.x && point.x <= stroke.x + stroke.w && point.y >= stroke.y && point.y <= stroke.y + stroke.h) return 0;
  const right = stroke.x + stroke.w;
  const bottom = stroke.y + stroke.h;
  return Math.min(
    pointSegmentDistance(point.x, point.y, stroke.x, stroke.y, right, stroke.y),
    pointSegmentDistance(point.x, point.y, right, stroke.y, right, bottom),
    pointSegmentDistance(point.x, point.y, right, bottom, stroke.x, bottom),
    pointSegmentDistance(point.x, point.y, stroke.x, bottom, stroke.x, stroke.y),
  );
}

function pointSegmentDistance(px, py, x1, y1, x2, y2) {
  const nearest = nearestOnSegment(px, py, x1, y1, x2, y2);
  return Math.hypot(px - nearest.x, py - nearest.y);
}

function hitSymbolStroke(point) {
  const reach = Math.max(symbolReach() * 1.25, 0.65);
  for (let index = symbolStrokes.length - 1; index >= 0; index -= 1) {
    if (strokeDistance(symbolStrokes[index], point) <= reach) return index;
  }
  return -1;
}

function symbolRoundPoint(point) {
  return {
    x: Math.round(Math.min(symbolExtent, Math.max(0, point.x)) * 100) / 100,
    y: Math.round(Math.min(symbolExtent, Math.max(0, point.y)) * 100) / 100,
  };
}

function symbolReach() {
  const pad = document.getElementById("symbol-pad");
  const rect = pad.getBoundingClientRect();
  return rect.width ? (10 / rect.width) * symbolView.size : 1;
}

function nearestOnSegment(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const length = dx * dx + dy * dy;
  if (length < 1e-6) return { x: x1, y: y1 };
  const t = Math.min(1, Math.max(0, ((px - x1) * dx + (py - y1) * dy) / length));
  return { x: x1 + t * dx, y: y1 + t * dy };
}

function nearestOnEllipse(px, py, cx, cy, rx, ry) {
  let best = { x: cx + rx, y: cy };
  let bestDistance = Infinity;
  for (let step = 0; step < 48; step += 1) {
    const angle = (step / 48) * Math.PI * 2;
    const x = cx + rx * Math.cos(angle);
    const y = cy + ry * Math.sin(angle);
    const distance = Math.hypot(px - x, py - y);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = { x, y };
    }
  }
  return best;
}

function snapSymbolPoint(point, origin, ignorePort) {
  const reach = symbolReach();
  let best = null;
  let bestDistance = reach;
  const consider = (x, y) => {
    const distance = Math.hypot(x - point.x, y - point.y);
    if (distance <= bestDistance) {
      bestDistance = distance;
      best = { x, y };
    }
  };
  const step = symbolGridStep();
  const snapGrid = (value) => Math.min(symbolExtent, Math.max(0, Math.round(value / step) * step));
  const gridX = snapGrid(point.x);
  const gridY = snapGrid(point.y);
  if (Math.abs(gridX - point.x) <= reach) consider(gridX, point.y);
  if (Math.abs(gridY - point.y) <= reach) consider(point.x, gridY);
  for (const [index, stroke] of symbolStrokes.entries()) {
    if (stroke.kind === "text") {
      if (!(symbolDrag && symbolDrag.kind === "text" && symbolDrag.index === index)) consider(stroke.x, stroke.y);
      continue;
    }
    if (stroke.kind === "polyline") {
      const points = stroke.points || [];
      points.forEach((corner) => consider(corner.x, corner.y));
      for (let place = 1; place < points.length; place += 1) {
        const onLine = nearestOnSegment(point.x, point.y, points[place - 1].x, points[place - 1].y, points[place].x, points[place].y);
        consider(onLine.x, onLine.y);
      }
      continue;
    }
    if (stroke.kind === "line") {
      consider(stroke.x1, stroke.y1);
      consider(stroke.x2, stroke.y2);
      const onLine = nearestOnSegment(point.x, point.y, stroke.x1, stroke.y1, stroke.x2, stroke.y2);
      consider(onLine.x, onLine.y);
      continue;
    }
    const right = stroke.x + stroke.w;
    const bottom = stroke.y + stroke.h;
    if (stroke.kind === "ellipse") {
      const cx = stroke.x + stroke.w / 2;
      const cy = stroke.y + stroke.h / 2;
      consider(cx, cy);
      consider(stroke.x, cy);
      consider(right, cy);
      consider(cx, stroke.y);
      consider(cx, bottom);
      const onEllipse = nearestOnEllipse(point.x, point.y, cx, cy, stroke.w / 2, stroke.h / 2);
      consider(onEllipse.x, onEllipse.y);
      continue;
    }
    consider(stroke.x, stroke.y);
    consider(right, stroke.y);
    consider(right, bottom);
    consider(stroke.x, bottom);
    consider(stroke.x + stroke.w / 2, stroke.y + stroke.h / 2);
    for (const edge of [
      [stroke.x, stroke.y, right, stroke.y],
      [right, stroke.y, right, bottom],
      [right, bottom, stroke.x, bottom],
      [stroke.x, bottom, stroke.x, stroke.y],
    ]) {
      const onEdge = nearestOnSegment(point.x, point.y, edge[0], edge[1], edge[2], edge[3]);
      consider(onEdge.x, onEdge.y);
    }
  }
  padPorts.forEach((port, index) => {
    if (index !== ignorePort) consider(port.x, port.y);
  });
  if (!best && origin) {
    if (Math.abs(point.x - origin.x) <= reach) consider(origin.x, point.y);
    if (Math.abs(point.y - origin.y) <= reach) consider(point.x, origin.y);
  }
  return symbolRoundPoint(best || point);
}

function symbolViewPoint(event) {
  const pad = document.getElementById("symbol-pad");
  const rect = pad.getBoundingClientRect();
  return {
    x: symbolView.x + (rect.width ? ((event.clientX - rect.left) / rect.width) * symbolView.size : 0),
    y: symbolView.y + (rect.height ? ((event.clientY - rect.top) / rect.height) * symbolView.size : 0),
  };
}

function symbolRawPoint(event) {
  const point = symbolViewPoint(event);
  return {
    x: Math.min(symbolExtent, Math.max(0, point.x)),
    y: Math.min(symbolExtent, Math.max(0, point.y)),
  };
}

function symbolPadPoint(event) {
  const raw = symbolRawPoint(event);
  const drawingLine = symbolDrag && symbolDrag.kind === "line";
  const ignorePort = symbolDrag && symbolDrag.kind === "port" ? symbolDrag.index : -1;
  if (!symbolSnap || event.shiftKey) return symbolRoundPoint(raw);
  const origin = drawingLine ? { x: symbolDrag.x, y: symbolDrag.y } : null;
  return snapSymbolPoint(raw, origin, ignorePort);
}

function setSymbolView(x, y, size) {
  const next = Math.min(symbolExtent, Math.max(4, size));
  symbolView = {
    x: Math.min(symbolExtent - next, Math.max(0, x)),
    y: Math.min(symbolExtent - next, Math.max(0, y)),
    size: next,
  };
  const pad = document.getElementById("symbol-pad");
  pad.setAttribute("viewBox", `${symbolView.x} ${symbolView.y} ${symbolView.size} ${symbolView.size}`);
  const label = document.getElementById("symbol-zoom");
  if (label) {
    const sizePercent = (symbolExtent / 40) * 100;
    const detailPercent = (symbolExtent / next) * 100;
    label.textContent = `${Math.round(Math.max(sizePercent, detailPercent))}%`;
  }
  renderSymbolPad();
}

function growSymbol() {
  const next = Math.min(160, Math.round(symbolExtent * 1.25 * 100) / 100);
  if (next <= symbolExtent + 0.01) return;
  const before = symbolSnapshot();
  const shift = (next - symbolExtent) / 2;
  symbolExtent = next;
  symbolStrokes = symbolStrokes.map((stroke) => placeStroke(stroke, shift, shift));
  padPorts.forEach((port) => {
    port.x = roundSymbol(port.x + shift);
    port.y = roundSymbol(port.y + shift);
  });
  if (symbolImage) {
    symbolImage = {
      ...symbolImage,
      x: roundSymbol(symbolImage.x + shift),
      y: roundSymbol(symbolImage.y + shift),
    };
  }
  if (symbolTextEdit) {
    symbolTextEdit.x = roundSymbol(symbolTextEdit.x + shift);
    symbolTextEdit.y = roundSymbol(symbolTextEdit.y + shift);
  }
  if (symbolChain) {
    symbolChain.points.forEach((point) => {
      point.x = roundSymbol(point.x + shift);
      point.y = roundSymbol(point.y + shift);
    });
    if (symbolChain.hover) {
      symbolChain.hover.x = roundSymbol(symbolChain.hover.x + shift);
      symbolChain.hover.y = roundSymbol(symbolChain.hover.y + shift);
    }
  }
  pushSymbolHistory(before);
  setSymbolView(0, 0, next);
}

function zoomSymbol(factor, anchor) {
  if (factor < 1 && symbolView.size >= symbolExtent - 0.25) {
    growSymbol();
    return;
  }
  const next = Math.min(symbolExtent, Math.max(4, symbolView.size / factor));
  const ax = anchor ? anchor.x : symbolView.x + symbolView.size / 2;
  const ay = anchor ? anchor.y : symbolView.y + symbolView.size / 2;
  const rx = (ax - symbolView.x) / symbolView.size;
  const ry = (ay - symbolView.y) / symbolView.size;
  setSymbolView(ax - rx * next, ay - ry * next, next);
}

function renderSymbolPad() {
  const pad = document.getElementById("symbol-pad");
  const unit = symbolView.size / 40;
  pad.replaceChildren();
  el("rect", {
    x: 0.3, y: 0.3, width: symbolExtent - 0.6, height: symbolExtent - 0.6,
    fill: "#fffcf7", stroke: "#c8bfb4", "stroke-width": 0.35 * unit,
  }, pad);
  const step = symbolGridStep();
  for (let mark = step; mark < symbolExtent; mark += step) {
    const major = mark % 10 === 0;
    const stroke = major ? "#e2dcd2" : "#f3efe8";
    const width = (major ? 0.2 : 0.12) * unit;
    el("line", { x1: mark, y1: 0, x2: mark, y2: symbolExtent, stroke, "stroke-width": width }, pad);
    el("line", { x1: 0, y1: mark, x2: symbolExtent, y2: mark, stroke, "stroke-width": width }, pad);
  }
  const strokes = symbolStrokes.slice();
  if (symbolDrag && symbolDrag.preview) strokes.push(symbolDrag.preview);
  if (symbolChain && symbolChain.points.length >= 2) {
    const points = symbolChain.points.slice();
    if (symbolChain.hover) points.push(symbolChain.hover);
    strokes.push({ kind: "polyline", points, weight: symbolWeight === 2 ? 2 : undefined });
  }
  const draft = symbolTextEdit && symbolTextInput() ? symbolTextInput().value.trim() : "";
  if (symbolTextEdit && draft) {
    strokes.push({ kind: "text", x: symbolTextEdit.x, y: symbolTextEdit.y, text: draft, size: symbolTextEdit.size });
  }
  drawCustomSymbol(pad, {
    x: 0,
    y: 0,
    w: symbolExtent,
    h: symbolExtent,
    text: "",
    symbol: { name: "Symbol", extent: symbolExtent, strokes, ports: [], image: symbolImage },
  }, { stroke: "#1c1915", sw: 0.55 * unit, fill: "none" });
  if (symbolChain) {
    for (const point of symbolChain.points) {
      el("circle", { cx: point.x, cy: point.y, r: 0.7 * unit, fill: "#184e86" }, pad);
    }
  }
  if (symbolTextEdit && !draft) {
    const mark = 1.1 * unit;
    el("line", {
      x1: symbolTextEdit.x - mark, y1: symbolTextEdit.y, x2: symbolTextEdit.x + mark, y2: symbolTextEdit.y,
      stroke: "#184e86", "stroke-width": 0.35 * unit,
    }, pad);
    el("line", {
      x1: symbolTextEdit.x, y1: symbolTextEdit.y - mark, x2: symbolTextEdit.x, y2: symbolTextEdit.y + mark,
      stroke: "#184e86", "stroke-width": 0.35 * unit,
    }, pad);
  }
  if (symbolSelected >= 0 && symbolStrokes[symbolSelected]) {
    const chosen = { ...symbolStrokes[symbolSelected] };
    delete chosen.fill;
    drawCustomSymbol(pad, {
      x: 0, y: 0, w: symbolExtent, h: symbolExtent, text: "",
      symbol: { name: "Symbol", extent: symbolExtent, strokes: [chosen], ports: [] },
    }, { stroke: "#184e86", sw: 0.7 * unit, fill: "none" });
  }
  for (const port of padPorts) {
    el("circle", {
      cx: port.x,
      cy: port.y,
      r: 1.15 * unit,
      fill: "#fffcf7",
      stroke: "#184e86",
      "stroke-width": 0.4 * unit,
    }, pad);
    const vector = PORT_VECTOR[port.dir] || PORT_VECTOR.bottom;
    el("line", {
      x1: port.x,
      y1: port.y,
      x2: port.x + vector[0] * 2.4 * unit,
      y2: port.y + vector[1] * 2.4 * unit,
      stroke: "#184e86",
      "stroke-width": 0.45 * unit,
      "stroke-linecap": "round",
    }, pad);
  }
  if (symbolImageOn && symbolImage && symbolTool === "select") {
    const unitBox = 1.5 * unit;
    el("rect", {
      x: symbolImage.x,
      y: symbolImage.y,
      width: symbolImage.w,
      height: symbolImage.h,
      fill: "none",
      stroke: "#184e86",
      "stroke-width": 0.35 * unit,
      "stroke-dasharray": `${1.1 * unit} ${0.7 * unit}`,
    }, pad);
    for (const [name, hx, hy] of symbolImageHandles(symbolImage)) {
      const edge = name.length === 1;
      const wide = name === "n" || name === "s";
      el("rect", {
        x: hx - (edge && !wide ? unitBox * 0.35 : unitBox),
        y: hy - (edge && wide ? unitBox * 0.35 : unitBox),
        width: edge && !wide ? unitBox * 0.7 : unitBox * 2,
        height: edge && wide ? unitBox * 0.7 : unitBox * 2,
        fill: "#fffcf7",
        stroke: "#184e86",
        "stroke-width": 0.28 * unit,
      }, pad);
    }
  }
  syncSymbolStyleButtons();
  syncSymbolImageButton();
}

function symbolTextInput() {
  return document.getElementById("symbol-text-input");
}

function closeSymbolText() {
  const hadDraft = symbolTextEdit;
  symbolTextEdit = null;
  const input = symbolTextInput();
  const row = document.getElementById("symbol-text-row");
  if (input) input.value = "";
  if (row && symbolTool !== "text") row.hidden = true;
  if (hadDraft) renderSymbolPad();
}

function openSymbolText(point, index) {
  const input = symbolTextInput();
  const row = document.getElementById("symbol-text-row");
  const existing = index >= 0 ? symbolStrokes[index] : null;
  symbolTextEdit = {
    index,
    x: point.x,
    y: point.y,
    size: existing && existing.size ? existing.size : symbolTextSize,
  };
  if (row) row.hidden = false;
  input.value = existing ? existing.text : input.value;
  const placeCaret = () => {
    if (!symbolTextEdit || symbolTextEdit.index !== index) return;
    input.focus();
    if (existing) input.select();
  };
  placeCaret();
  setTimeout(placeCaret, 0);
  renderSymbolPad();
}

function commitSymbolText() {
  const input = symbolTextInput();
  const edit = symbolTextEdit;
  if (!input || !edit) return;
  const text = input.value.trim().replace(/\s+/g, " ").slice(0, 40);
  symbolTextEdit = null;
  input.value = "";
  if (!text) {
    if (edit.index >= 0) {
      const before = symbolSnapshot();
      symbolStrokes.splice(edit.index, 1);
      if (symbolSelected === edit.index) symbolSelected = -1;
      pushSymbolHistory(before);
    }
    renderSymbolPad();
    return;
  }
  const stroke = sanitizeStroke({ kind: "text", x: edit.x, y: edit.y, text, size: edit.size }, symbolExtent);
  if (!stroke) {
    renderSymbolPad();
    return;
  }
  const before = symbolSnapshot();
  if (edit.index >= 0) symbolStrokes[edit.index] = stroke;
  else if (symbolStrokes.length < 40) {
    symbolStrokes.push(stroke);
    symbolSelected = symbolStrokes.length - 1;
  }
  pushSymbolHistory(before);
  renderSymbolPad();
}

function changeSymbolTextSize(delta) {
  const next = Math.min(16, Math.max(4, (symbolTextEdit ? symbolTextEdit.size : symbolTextSize) + delta));
  symbolTextSize = next;
  if (symbolTextEdit) {
    symbolTextEdit.size = next;
    renderSymbolPad();
    return;
  }
  const selected = symbolStrokes[symbolSelected];
  if (selected && selected.kind === "text") {
    const before = symbolSnapshot();
    selected.size = next;
    pushSymbolHistory(before);
    renderSymbolPad();
  }
}

function finishSymbolChain() {
  const chain = symbolChain;
  symbolChain = null;
  if (!chain || chain.points.length < 2 || symbolStrokes.length >= 40) {
    renderSymbolPad();
    return;
  }
  const stroke = sanitizeStroke({
    kind: "polyline",
    points: chain.points,
    closed: chain.closed === true,
    fill: chain.closed === true && symbolFill,
    weight: symbolWeight,
  }, symbolExtent);
  if (!stroke) {
    renderSymbolPad();
    return;
  }
  symbolStrokes.push(stroke);
  symbolSelected = symbolStrokes.length - 1;
  pushSymbolHistory(chain.before);
  renderSymbolPad();
}

function syncSymbolStyleButtons() {
  const stroke = symbolSelected >= 0 ? symbolStrokes[symbolSelected] : null;
  const canFill = stroke && (stroke.kind === "rect" || stroke.kind === "ellipse" || (stroke.kind === "polyline" && stroke.closed));
  const fill = canFill ? Boolean(stroke.fill) : symbolFill;
  const thick = stroke && stroke.kind !== "text" ? stroke.weight === 2 : symbolWeight === 2;
  const fillButton = document.getElementById("symbol-fill");
  const thickButton = document.getElementById("symbol-thick");
  if (fillButton) fillButton.setAttribute("aria-pressed", fill ? "true" : "false");
  if (thickButton) thickButton.setAttribute("aria-pressed", thick ? "true" : "false");
}

function toggleSymbolFill() {
  const stroke = symbolSelected >= 0 ? symbolStrokes[symbolSelected] : null;
  const canFill = stroke && (stroke.kind === "rect" || stroke.kind === "ellipse" || (stroke.kind === "polyline" && stroke.closed));
  if (canFill) {
    const before = symbolSnapshot();
    if (stroke.fill) delete stroke.fill;
    else stroke.fill = true;
    symbolFill = Boolean(stroke.fill);
    pushSymbolHistory(before);
    renderSymbolPad();
    return;
  }
  symbolFill = !symbolFill;
  syncSymbolStyleButtons();
}

function toggleSymbolThick() {
  const stroke = symbolSelected >= 0 ? symbolStrokes[symbolSelected] : null;
  if (stroke && stroke.kind !== "text") {
    const before = symbolSnapshot();
    if (stroke.weight === 2) delete stroke.weight;
    else stroke.weight = 2;
    symbolWeight = stroke.weight === 2 ? 2 : 1;
    pushSymbolHistory(before);
    renderSymbolPad();
    return;
  }
  symbolWeight = symbolWeight === 2 ? 1 : 2;
  syncSymbolStyleButtons();
}

function hitSymbolText(point) {
  const reach = Math.max(symbolReach() * 1.6, 1.2);
  let found = -1;
  symbolStrokes.forEach((stroke, index) => {
    if (stroke.kind !== "text") return;
    const half = Math.max(stroke.text.length * stroke.size * 0.32, reach);
    if (Math.abs(point.x - stroke.x) <= half && Math.abs(point.y - stroke.y) <= Math.max(stroke.size, reach)) found = index;
  });
  return found;
}

function setSymbolTool(tool) {
  commitSymbolText();
  if (symbolChain) finishSymbolChain();
  symbolImageOn = false;
  symbolTool = tool;
  const row = document.getElementById("symbol-text-row");
  if (row) row.hidden = tool !== "text";
  for (const name of ["select", "line", "rect", "ellipse", "circle", "polyline", "dot", "text", "point"]) {
    document.getElementById(`symbol-${name}`).setAttribute("aria-pressed", name === tool ? "true" : "false");
  }
}

function openSymbolEditor() {
  symbolStrokes = [];
  padPorts = [];
  symbolDrag = null;
  symbolChain = null;
  symbolSelected = -1;
  symbolTextEdit = null;
  symbolUndo = [];
  symbolRedo = [];
  symbolFill = false;
  symbolWeight = 1;
  symbolTextSize = 7;
  symbolExtent = 40;
  symbolImage = null;
  symbolImageOn = false;
  symbolSnap = true;
  const file = document.getElementById("symbol-image-file");
  if (file) file.value = "";
  const input = symbolTextInput();
  if (input) input.value = "";
  const row = document.getElementById("symbol-text-row");
  if (row) row.hidden = true;
  document.getElementById("symbol-snap").setAttribute("aria-pressed", "true");
  document.getElementById("symbol-fill").setAttribute("aria-pressed", "false");
  document.getElementById("symbol-thick").setAttribute("aria-pressed", "false");
  updateSymbolHistoryButtons();
  setSymbolTool("line");
  document.getElementById("symbol-name").value = "";
  document.getElementById("symbol-note").textContent = "";
  setSymbolView(0, 0, 40);
  document.getElementById("symbol-dialog").showModal();
  document.getElementById("symbol-name").focus();
}

function hitSymbolPort(point) {
  const reach = Math.max(symbolReach() * 1.4, 0.8);
  let found = -1;
  padPorts.forEach((port, index) => {
    if (Math.hypot(port.x - point.x, port.y - point.y) <= reach) found = index;
  });
  return found;
}

function symbolImagePoint(event) {
  const raw = symbolRawPoint(event);
  if (!symbolSnap || event.shiftKey) return raw;
  const step = symbolGridStep();
  return {
    x: Math.round(raw.x / step) * step,
    y: Math.round(raw.y / step) * step,
  };
}

function symbolImageHandles(image) {
  const { x, y, w, h } = image;
  return [
    ["nw", x, y],
    ["n", x + w / 2, y],
    ["ne", x + w, y],
    ["e", x + w, y + h / 2],
    ["se", x + w, y + h],
    ["s", x + w / 2, y + h],
    ["sw", x, y + h],
    ["w", x, y + h / 2],
  ];
}

function hitSymbolImageHandle(point) {
  if (!symbolImageOn || !symbolImage) return "";
  const reach = Math.max(symbolReach() * 1.3, 0.9);
  let found = "";
  for (const [name, x, y] of symbolImageHandles(symbolImage)) {
    if (Math.abs(point.x - x) <= reach && Math.abs(point.y - y) <= reach) found = name;
  }
  return found;
}

function hitSymbolImageBody(point) {
  const image = symbolImage;
  if (!image) return false;
  return point.x >= image.x && point.x <= image.x + image.w && point.y >= image.y && point.y <= image.y + image.h;
}

function clampSymbol(value, low, high) {
  return Math.min(high, Math.max(low, value));
}

function layoutSymbolImage(origin, handle, point) {
  const minSize = 4;
  const extent = symbolExtent;
  const crop = { ...(origin.crop || { x: 0, y: 0, w: 1, h: 1 }) };
  let x = origin.x;
  let y = origin.y;
  let w = origin.w;
  let h = origin.h;
  const right = origin.x + origin.w;
  const bottom = origin.y + origin.h;
  if (handle === "move") {
    x = clampSymbol(point.x, 0, extent - w);
    y = clampSymbol(point.y, 0, extent - h);
  } else if (handle.length === 2) {
    if (handle.includes("w")) x = clampSymbol(point.x, 0, right - minSize);
    if (handle.includes("n")) y = clampSymbol(point.y, 0, bottom - minSize);
    const nextRight = handle.includes("e") ? clampSymbol(point.x, origin.x + minSize, extent) : right;
    const nextBottom = handle.includes("s") ? clampSymbol(point.y, origin.y + minSize, extent) : bottom;
    w = (handle.includes("w") ? right : nextRight) - x;
    h = (handle.includes("n") ? bottom : nextBottom) - y;
  } else if (handle === "w" || handle === "e") {
    const sourceRight = crop.x + crop.w;
    if (handle === "w") {
      x = clampSymbol(point.x, 0, right - minSize);
      w = right - x;
      let nextW = crop.w * (w / origin.w);
      let nextX = sourceRight - nextW;
      if (nextX < 0) {
        nextX = 0;
        nextW = sourceRight;
      }
      if (nextW < 0.05) {
        nextW = 0.05;
        nextX = Math.max(0, sourceRight - nextW);
      }
      crop.x = nextX;
      crop.w = nextW;
    } else {
      w = clampSymbol(point.x, x + minSize, extent) - x;
      let nextW = crop.w * (w / origin.w);
      if (crop.x + nextW > 1) nextW = 1 - crop.x;
      if (nextW < 0.05) nextW = 0.05;
      crop.w = nextW;
    }
  } else if (handle === "n" || handle === "s") {
    const sourceBottom = crop.y + crop.h;
    if (handle === "n") {
      y = clampSymbol(point.y, 0, bottom - minSize);
      h = bottom - y;
      let nextH = crop.h * (h / origin.h);
      let nextY = sourceBottom - nextH;
      if (nextY < 0) {
        nextY = 0;
        nextH = sourceBottom;
      }
      if (nextH < 0.05) {
        nextH = 0.05;
        nextY = Math.max(0, sourceBottom - nextH);
      }
      crop.y = nextY;
      crop.h = nextH;
    } else {
      h = clampSymbol(point.y, y + minSize, extent) - y;
      let nextH = crop.h * (h / origin.h);
      if (crop.y + nextH > 1) nextH = 1 - crop.y;
      if (nextH < 0.05) nextH = 0.05;
      crop.h = nextH;
    }
  }
  crop.x = clampSymbol(crop.x, 0, 0.95);
  crop.y = clampSymbol(crop.y, 0, 0.95);
  crop.w = clampSymbol(crop.w, 0.05, 1 - crop.x);
  crop.h = clampSymbol(crop.h, 0.05, 1 - crop.y);
  const picture = {
    href: origin.href,
    x: Math.round(x * 100) / 100,
    y: Math.round(y * 100) / 100,
    w: Math.round(Math.max(minSize, w) * 100) / 100,
    h: Math.round(Math.max(minSize, h) * 100) / 100,
  };
  const stored = sanitizeImageCrop(crop);
  if (stored) picture.crop = stored;
  if (origin.rotation) picture.rotation = origin.rotation;
  return picture;
}

function turnSymbolImage() {
  if (!symbolImage) return;
  const before = symbolSnapshot();
  const image = symbolImage;
  const w = image.h;
  const h = image.w;
  const x = Math.min(symbolExtent - w, Math.max(0, image.x + image.w / 2 - w / 2));
  const y = Math.min(symbolExtent - h, Math.max(0, image.y + image.h / 2 - h / 2));
  const rotation = ((image.rotation || 0) + 90) % 360;
  symbolImage = {
    href: image.href,
    x: Math.round(x * 100) / 100,
    y: Math.round(y * 100) / 100,
    w: Math.round(w * 100) / 100,
    h: Math.round(h * 100) / 100,
  };
  if (image.crop) symbolImage.crop = image.crop;
  if (rotation) symbolImage.rotation = rotation;
  symbolImageOn = true;
  setSymbolTool("select");
  symbolImageOn = true;
  pushSymbolHistory(before);
  renderSymbolPad();
}

function onSymbolPointerDown(event) {
  if (event.button === 1 || event.button === 2) {
    symbolDrag = {
      kind: "pan",
      x: event.clientX,
      y: event.clientY,
      viewX: symbolView.x,
      viewY: symbolView.y,
    };
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch (error) {
      // The view still moves while the pointer stays over the pad.
    }
    return;
  }
  if (event.button !== 0) return;
  const raw = symbolRawPoint(event);
  const point = symbolPadPoint(event);
  if (symbolTool === "select") {
    const imageHandle = hitSymbolImageHandle(raw);
    if (imageHandle && symbolImage) {
      symbolSelected = -1;
      symbolDrag = {
        kind: "image",
        handle: imageHandle,
        before: symbolSnapshot(),
        origin: JSON.parse(JSON.stringify(symbolImage)),
        rawX: raw.x,
        rawY: raw.y,
      };
      try {
        event.currentTarget.setPointerCapture(event.pointerId);
      } catch (error) {
        // The picture still changes while the pointer stays over the pad.
      }
      renderSymbolPad();
      return;
    }
    const index = hitSymbolStroke(raw);
    if (index >= 0 && event.shiftKey) {
      symbolImageOn = false;
      symbolSelected = index;
      deleteSelectedSymbolStroke();
      return;
    }
    if (index >= 0) {
      symbolImageOn = false;
      symbolSelected = index;
      symbolDrag = {
        kind: "move",
        index,
        rawX: raw.x,
        rawY: raw.y,
        before: symbolSnapshot(),
        origin: JSON.parse(JSON.stringify(symbolStrokes[index])),
      };
      try {
        event.currentTarget.setPointerCapture(event.pointerId);
      } catch (error) {
        // The stroke still moves while the pointer stays over the pad.
      }
      renderSymbolPad();
      return;
    }
    if (symbolImage && hitSymbolImageBody(raw)) {
      if (event.shiftKey) {
        clearSymbolImage();
        return;
      }
      symbolSelected = -1;
      symbolImageOn = true;
      symbolDrag = {
        kind: "image",
        handle: "move",
        before: symbolSnapshot(),
        origin: JSON.parse(JSON.stringify(symbolImage)),
        rawX: raw.x,
        rawY: raw.y,
      };
      try {
        event.currentTarget.setPointerCapture(event.pointerId);
      } catch (error) {
        // The picture still moves while the pointer stays over the pad.
      }
      renderSymbolPad();
      return;
    }
    symbolImageOn = false;
    symbolSelected = -1;
    renderSymbolPad();
    return;
  }
  if (symbolTool === "polyline") {
    if (!symbolChain && symbolStrokes.length >= 40) return;
    if (!symbolChain) {
      symbolChain = { points: [point], before: symbolSnapshot(), closed: false };
    } else {
      const first = symbolChain.points[0];
      if (symbolChain.points.length >= 3 && Math.hypot(point.x - first.x, point.y - first.y) <= Math.max(symbolReach(), 0.8)) {
        symbolChain.closed = true;
        finishSymbolChain();
        return;
      }
      const last = symbolChain.points[symbolChain.points.length - 1];
      if (Math.hypot(point.x - last.x, point.y - last.y) >= 0.5) symbolChain.points.push(point);
      if (event.detail >= 2) {
        finishSymbolChain();
        return;
      }
    }
    renderSymbolPad();
    return;
  }
  if (symbolTool === "dot") {
    if (symbolStrokes.length >= 40) return;
    const before = symbolSnapshot();
    const stroke = symbolDot(point);
    if (!stroke) return;
    symbolStrokes.push(stroke);
    symbolSelected = symbolStrokes.length - 1;
    pushSymbolHistory(before);
    renderSymbolPad();
    return;
  }
  if (symbolTool === "point") {
    const index = hitSymbolPort(raw);
    if (index >= 0 && event.shiftKey) {
      const before = symbolSnapshot();
      padPorts.splice(index, 1);
      padPorts.forEach((port, place) => { port.id = `n${place + 1}`; });
      pushSymbolHistory(before);
      renderSymbolPad();
      return;
    }
    const before = symbolSnapshot();
    if (index >= 0) {
      const port = padPorts[index];
      symbolDrag = { kind: "port", index, moved: false, x: port.x, y: port.y, rawX: raw.x, rawY: raw.y, before };
    } else if (padPorts.length < 16) {
      padPorts.push({
        id: `n${padPorts.length + 1}`,
        x: point.x,
        y: point.y,
        dir: symbolNearestSide(point.x, point.y),
      });
      symbolDrag = { kind: "port", index: padPorts.length - 1, moved: true, x: point.x, y: point.y, before };
    }
    if (symbolDrag) {
      try {
        event.currentTarget.setPointerCapture(event.pointerId);
      } catch (error) {
        // The point still moves while the pointer stays over the pad.
      }
    }
    renderSymbolPad();
    return;
  }
  if (symbolTool === "text") {
    event.preventDefault();
    const index = hitSymbolText(raw);
    if (index >= 0 && event.shiftKey) {
      const before = symbolSnapshot();
      symbolStrokes.splice(index, 1);
      if (symbolSelected === index) symbolSelected = -1;
      symbolTextEdit = null;
      pushSymbolHistory(before);
      renderSymbolPad();
      return;
    }
    if (index >= 0) {
      if (symbolTextEdit && symbolTextEdit.index !== index) commitSymbolText();
      const stroke = symbolStrokes[index];
      if (!stroke) return;
      symbolDrag = {
        kind: "text",
        index,
        moved: false,
        rawX: raw.x,
        rawY: raw.y,
        before: symbolSnapshot(),
      };
      try {
        event.currentTarget.setPointerCapture(event.pointerId);
      } catch (error) {
        // The words still move while the pointer stays over the pad.
      }
      return;
    }
    if (symbolTextEdit && symbolTextEdit.index === -1) {
      symbolTextEdit.x = point.x;
      symbolTextEdit.y = point.y;
      symbolTextInput().focus();
      renderSymbolPad();
      return;
    }
    commitSymbolText();
    if (symbolStrokes.length < 40) openSymbolText(point, -1);
    return;
  }
  if (symbolTool !== "line" && symbolTool !== "rect" && symbolTool !== "ellipse" && symbolTool !== "circle") return;
  if (symbolStrokes.length >= 40) return;
  symbolDrag = { kind: symbolTool, x: point.x, y: point.y, point, before: symbolSnapshot() };
  try {
    event.currentTarget.setPointerCapture(event.pointerId);
  } catch (error) {
    // The stroke still ends on pointerup.
  }
}

function onSymbolPointerMove(event) {
  if (symbolChain && !symbolDrag) {
    symbolChain.hover = symbolPadPoint(event);
    renderSymbolPad();
    return;
  }
  if (!symbolDrag) return;
  if (symbolDrag.kind === "pan") {
    const pad = document.getElementById("symbol-pad");
    const rect = pad.getBoundingClientRect();
    const dx = rect.width ? ((event.clientX - symbolDrag.x) / rect.width) * symbolView.size : 0;
    const dy = rect.height ? ((event.clientY - symbolDrag.y) / rect.height) * symbolView.size : 0;
    setSymbolView(symbolDrag.viewX - dx, symbolDrag.viewY - dy, symbolView.size);
    return;
  }
  const point = symbolPadPoint(event);
  if (symbolDrag.kind === "port") {
    const rawNow = symbolRawPoint(event);
    const moved = Math.hypot(rawNow.x - symbolDrag.rawX, rawNow.y - symbolDrag.rawY) > Math.max(symbolReach() * 0.55, 0.4);
    if (moved) symbolDrag.moved = true;
    if (!symbolDrag.moved) return;
    const port = padPorts[symbolDrag.index];
    port.x = point.x;
    port.y = point.y;
    port.dir = symbolNearestSide(point.x, point.y);
    renderSymbolPad();
    return;
  }
  if (symbolDrag.kind === "move") {
    const rawNow = symbolRawPoint(event);
    symbolStrokes[symbolDrag.index] = placeStroke(symbolDrag.origin, rawNow.x - symbolDrag.rawX, rawNow.y - symbolDrag.rawY);
    renderSymbolPad();
    return;
  }
  if (symbolDrag.kind === "image") {
    const at = symbolImagePoint(event);
    const dx = at.x - symbolDrag.rawX;
    const dy = at.y - symbolDrag.rawY;
    const point = symbolDrag.handle === "move"
      ? { x: symbolDrag.origin.x + dx, y: symbolDrag.origin.y + dy }
      : at;
    symbolImage = layoutSymbolImage(symbolDrag.origin, symbolDrag.handle, point);
    renderSymbolPad();
    return;
  }
  if (symbolDrag.kind === "text") {
    const rawNow = symbolRawPoint(event);
    const moved = Math.hypot(rawNow.x - symbolDrag.rawX, rawNow.y - symbolDrag.rawY) > Math.max(symbolReach() * 0.55, 0.4);
    if (moved) symbolDrag.moved = true;
    if (!symbolDrag.moved) return;
    const stroke = symbolStrokes[symbolDrag.index];
    stroke.x = point.x;
    stroke.y = point.y;
    renderSymbolPad();
    return;
  }
  symbolDrag.point = point;
  symbolDrag.preview = symbolStroke(symbolDrag.kind, symbolDrag.x, symbolDrag.y, point.x, point.y);
  renderSymbolPad();
}

function onSymbolPointerUp() {
  if (!symbolDrag) return;
  const drag = symbolDrag;
  symbolDrag = null;
  if (drag.kind === "pan") return;
  if (drag.kind === "port") {
    if (!drag.moved) {
      const port = padPorts[drag.index];
      const dirs = ["top", "right", "bottom", "left"];
      port.dir = dirs[(dirs.indexOf(port.dir) + 1) % dirs.length];
    }
    pushSymbolHistory(drag.before);
    renderSymbolPad();
    return;
  }
  if (drag.kind === "move" || drag.kind === "image") {
    pushSymbolHistory(drag.before);
    renderSymbolPad();
    return;
  }
  if (drag.kind === "text") {
    const stroke = symbolStrokes[drag.index];
    if (stroke && !drag.moved) openSymbolText({ x: stroke.x, y: stroke.y }, drag.index);
    else {
      pushSymbolHistory(drag.before);
      renderSymbolPad();
    }
    return;
  }
  if (drag.preview && symbolStrokes.length < 40) {
    symbolStrokes.push(drag.preview);
    symbolSelected = symbolStrokes.length - 1;
    pushSymbolHistory(drag.before);
  }
  renderSymbolPad();
}

function saveCustomSymbol(event) {
  event.preventDefault();
  if (symbolChain) finishSymbolChain();
  commitSymbolText();
  const note = document.getElementById("symbol-note");
  const name = document.getElementById("symbol-name").value.trim().replace(/\s+/g, " ");
  if (!name || (!symbolStrokes.length && !symbolImage)) {
    note.textContent = ui("symbol-empty");
    return;
  }
  note.textContent = "";
  fetch("/api/symbols", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      name,
      extent: symbolExtent,
      strokes: symbolStrokes,
      ...(symbolImage ? { image: symbolImage } : {}),
      ports: padPorts.map((port) => ({ x: port.x, y: port.y, dir: port.dir })),
    }),
  })
    .then(async (response) => {
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        if (payload.error === "full") note.textContent = ui("symbol-full");
        else if (payload.error === "store") note.textContent = ui("symbol-store");
        else note.textContent = ui("symbol-failed");
        return;
      }
      document.getElementById("symbol-dialog").close();
      setStatus(ui("symbol-saved"));
      loadCustomSymbols();
    })
    .catch(() => {
      note.textContent = ui("symbol-failed");
    });
}

document.getElementById("symbol-zoom-in").addEventListener("click", () => zoomSymbol(1.25));
document.getElementById("symbol-zoom-out").addEventListener("click", () => zoomSymbol(1 / 1.25));
function syncSymbolImageButton() {
  const clear = document.getElementById("symbol-image-clear");
  const turn = document.getElementById("symbol-image-turn");
  if (clear) clear.hidden = !symbolImage;
  if (turn) turn.hidden = !symbolImage;
}

function fitSymbolImage(pixelW, pixelH) {
  const aspect = pixelW / pixelH;
  const w = aspect >= 1 ? symbolExtent : symbolExtent * aspect;
  const h = aspect >= 1 ? symbolExtent / aspect : symbolExtent;
  return {
    x: Math.round(((symbolExtent - w) / 2) * 100) / 100,
    y: Math.round(((symbolExtent - h) / 2) * 100) / 100,
    w: Math.round(w * 100) / 100,
    h: Math.round(h * 100) / 100,
  };
}

function symbolImageHref(canvas) {
  const context = canvas.getContext("2d", { willReadFrequently: true });
  const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
  let transparent = false;
  for (let index = 3; index < pixels.length; index += 16) {
    if (pixels[index] < 250) {
      transparent = true;
      break;
    }
  }
  if (transparent) {
    const png = canvas.toDataURL("image/png");
    if (png.length <= 90000) return png;
    context.globalCompositeOperation = "destination-over";
    context.fillStyle = "#fffcf7";
    context.fillRect(0, 0, canvas.width, canvas.height);
  }
  let quality = 0.82;
  let href = canvas.toDataURL("image/jpeg", quality);
  while (href.length > 90000 && quality > 0.42) {
    quality -= 0.1;
    href = canvas.toDataURL("image/jpeg", quality);
  }
  return href.length <= 90000 ? href : "";
}

function readSymbolImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      URL.revokeObjectURL(url);
      const longest = Math.max(image.width, image.height);
      const scale = longest > 256 ? 256 / longest : 1;
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(image.width * scale));
      canvas.height = Math.max(1, Math.round(image.height * scale));
      const context = canvas.getContext("2d");
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      const href = symbolImageHref(canvas);
      if (!href) {
        reject(new Error("large"));
        return;
      }
      resolve({ href, ...fitSymbolImage(canvas.width, canvas.height) });
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("decode"));
    };
    image.src = url;
  });
}

function chooseSymbolImage(file) {
  const note = document.getElementById("symbol-note");
  readSymbolImage(file)
    .then((image) => {
      const before = symbolSnapshot();
      symbolImage = image;
      setSymbolTool("select");
      symbolImageOn = true;
      if (note) note.textContent = "";
      pushSymbolHistory(before);
      renderSymbolPad();
    })
    .catch(() => {
      if (note) note.textContent = ui("symbol-image-failed");
    });
}

function clearSymbolImage() {
  if (!symbolImage) return;
  const before = symbolSnapshot();
  symbolImage = null;
  symbolImageOn = false;
  const file = document.getElementById("symbol-image-file");
  if (file) file.value = "";
  pushSymbolHistory(before);
  renderSymbolPad();
}

document.getElementById("symbol-image").addEventListener("click", () => {
  document.getElementById("symbol-image-file").click();
});
document.getElementById("symbol-image-clear").addEventListener("click", clearSymbolImage);
document.getElementById("symbol-image-turn").addEventListener("click", turnSymbolImage);
document.getElementById("symbol-image-file").addEventListener("change", (event) => {
  const file = event.target.files && event.target.files[0];
  event.target.value = "";
  if (file) chooseSymbolImage(file);
});
document.getElementById("symbol-undo").addEventListener("click", undoSymbol);
document.getElementById("symbol-redo").addEventListener("click", redoSymbol);
document.getElementById("symbol-fill").addEventListener("click", toggleSymbolFill);
document.getElementById("symbol-thick").addEventListener("click", toggleSymbolThick);
document.getElementById("symbol-text-smaller").addEventListener("mousedown", (event) => event.preventDefault());
document.getElementById("symbol-text-larger").addEventListener("mousedown", (event) => event.preventDefault());
document.getElementById("symbol-text-smaller").addEventListener("click", () => changeSymbolTextSize(-1));
document.getElementById("symbol-text-larger").addEventListener("click", () => changeSymbolTextSize(1));
document.getElementById("symbol-dialog").addEventListener("cancel", (event) => {
  if (!symbolChain) return;
  event.preventDefault();
  symbolChain = null;
  renderSymbolPad();
});
document.getElementById("symbol-snap").addEventListener("click", () => {
  symbolSnap = !symbolSnap;
  document.getElementById("symbol-snap").setAttribute("aria-pressed", symbolSnap ? "true" : "false");
});
document.getElementById("symbol-new").addEventListener("click", openSymbolEditor);
document.getElementById("symbol-cancel").addEventListener("click", () => {
  closeSymbolText();
  document.getElementById("symbol-dialog").close();
});
document.getElementById("symbol-form").addEventListener("submit", saveCustomSymbol);
const symbolTextField = document.getElementById("symbol-text-input");
symbolTextField.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    event.preventDefault();
    event.stopPropagation();
    closeSymbolText();
  }
  if (event.key === "Enter") {
    event.preventDefault();
    commitSymbolText();
  }
});
symbolTextField.addEventListener("input", () => {
  if (symbolTextEdit) renderSymbolPad();
});
symbolTextField.addEventListener("blur", () => commitSymbolText());
for (const name of ["select", "line", "rect", "ellipse", "circle", "polyline", "dot", "text", "point"]) {
  document.getElementById(`symbol-${name}`).addEventListener("click", () => setSymbolTool(name));
}
const symbolPad = document.getElementById("symbol-pad");
symbolPad.addEventListener("pointerdown", onSymbolPointerDown);
symbolPad.addEventListener("pointermove", onSymbolPointerMove);
symbolPad.addEventListener("pointerup", onSymbolPointerUp);
symbolPad.addEventListener("pointercancel", onSymbolPointerUp);
symbolPad.addEventListener("contextmenu", (event) => event.preventDefault());
symbolPad.addEventListener("wheel", (event) => {
  event.preventDefault();
  zoomSymbol(event.deltaY < 0 ? 1.25 : 1 / 1.25, symbolViewPoint(event));
}, { passive: false });

buildMasters();
loadCustomSymbols();
const langSelect = document.getElementById("lang");
langSelect.addEventListener("change", () => applyLanguage(langSelect.value));
state.savedSnapshot = serialize();
restoreDraft();
applyLanguage(state.lang);
askVisitorCookie();

function storedCookieChoice() {
  try {
    const value = localStorage.getItem("misio-cookies");
    return value === "yes" || value === "no" ? value : "";
  } catch (error) {
    return "";
  }
}

function rememberCookieChoice(value) {
  try {
    localStorage.setItem("misio-cookies", value);
  } catch (error) {
    // The notice can still be answered for this visit.
  }
}

function askVisitorCookie() {
  const notice = document.getElementById("cookie-notice");
  const choice = storedCookieChoice();
  if (!choice) {
    notice.hidden = false;
    return;
  }
  notice.hidden = true;
  noteUse("open", choice === "yes");
}

document.getElementById("cookie-accept").addEventListener("click", () => {
  rememberCookieChoice("yes");
  document.getElementById("cookie-notice").hidden = true;
  noteUse("open", true);
});

document.getElementById("cookie-refuse").addEventListener("click", () => {
  rememberCookieChoice("no");
  document.getElementById("cookie-notice").hidden = true;
  noteUse("open", false);
});

function noteUse(event, track) {
  const body = { event };
  if (event === "open") {
    body.language = state.lang;
    body.visitor = track === true;
  }
  fetch("/api/use", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }).catch(() => {});
}

function reportClientError(message, detail) {
  fetch("/api/client-error", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ message: String(message || "").slice(0, 500), detail: String(detail || "").slice(0, 800) }),
  }).catch(() => {});
}

window.addEventListener("error", (event) => {
  reportClientError(event.message || "Script error", [event.filename, event.lineno].filter(Boolean).join(":"));
});

window.addEventListener("unhandledrejection", (event) => {
  const reason = event.reason;
  const message = reason && reason.message ? reason.message : String(reason || "Unhandled error");
  reportClientError(message, "");
});

const tip = document.getElementById("tip");
const topbar = document.querySelector(".topbar");
let tipButton = null;
let tipTimer = 0;
let tipWarm = 0;

function iconButtonAt(x, y) {
  for (const button of topbar.querySelectorAll(".icon-btn")) {
    const rect = button.getBoundingClientRect();
    if (x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom) return button;
  }
  return null;
}

function tipWords(button) {
  const name = button.getAttribute("aria-label") || "";
  const full = button.dataset.uiTitle ? ui(button.dataset.uiTitle) : name;
  const sentence = full.split(". ")[0];
  const source = sentence.length <= 46 ? sentence : name;
  const match = source.match(/^(.*?) \(([^)]+)\)$/);
  if (match && match[1]) return { label: match[1], key: match[2] };
  return { label: source || name, key: "" };
}

function placeTip(button) {
  const rect = button.getBoundingClientRect();
  const box = tip.getBoundingClientRect();
  let left = rect.left + (rect.width - box.width) / 2;
  left = Math.max(8, Math.min(left, window.innerWidth - box.width - 8));
  let top = rect.bottom + 6;
  if (top + box.height > window.innerHeight - 8) top = Math.max(8, rect.top - box.height - 6);
  tip.style.left = `${left}px`;
  tip.style.top = `${top}px`;
}

function showTip(button) {
  const words = tipWords(button);
  if (!words.label) return;
  tip.replaceChildren();
  tip.append(words.label);
  if (words.key) {
    const key = document.createElement("span");
    key.className = "tip-key";
    key.textContent = words.key;
    tip.append(key);
  }
  tip.hidden = false;
  placeTip(button);
}

function hideTip(warm) {
  window.clearTimeout(tipTimer);
  tipTimer = 0;
  tipButton = null;
  tip.hidden = true;
  window.clearTimeout(tipWarm);
  tipWarm = warm ? window.setTimeout(() => { tipWarm = 0; }, 280) : 0;
}

function aimTip(button) {
  if (button === tipButton) return;
  window.clearTimeout(tipTimer);
  const shown = !tip.hidden;
  tipButton = button;
  const wait = shown || tipWarm ? 0 : 420;
  tipTimer = window.setTimeout(() => {
    if (tipButton === button) showTip(button);
  }, wait);
}

topbar.addEventListener("mousemove", (event) => {
  const button = iconButtonAt(event.clientX, event.clientY);
  if (!button) {
    if (tipButton) hideTip(true);
    return;
  }
  aimTip(button);
});
topbar.addEventListener("mouseleave", () => hideTip(true));
topbar.addEventListener("focusin", (event) => {
  const button = event.target.closest(".icon-btn");
  if (!button) return;
  window.clearTimeout(tipTimer);
  tipButton = button;
  showTip(button);
});
topbar.addEventListener("focusout", (event) => {
  const button = event.target.closest(".icon-btn");
  if (button && button === tipButton) hideTip(false);
});
window.addEventListener("pointerdown", () => hideTip(false));
window.addEventListener("scroll", () => hideTip(false), true);
window.addEventListener("keydown", (event) => {
  if (event.key === "Escape") hideTip(false);
});

window.Misio = {
  getDoc() {
    return JSON.parse(serialize());
  },
  loadText(text) {
    openText(text);
  },
  exportVisio,
  importVisio,
  lastDownload() {
    return lastDownload;
  },
  skipPrint: false,
};
