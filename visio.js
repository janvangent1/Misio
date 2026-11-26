"use strict";

// Read and write a Visio .vsdx package. A Misio drawing is stored inside the
// file so opening it here restores every shape. A drawing made in Visio is
// read as boxes, text, and connectors, with the fill, line, and text color.

const VISIO_NS = "http://schemas.microsoft.com/office/visio/2012/main";
const REL_NS = "http://schemas.openxmlformats.org/package/2006/relationships";
const PX_PER_INCH = 96;

const VISIO_NAMES = {
  "start/end": "terminator",
  terminator: "terminator",
  process: "process",
  decision: "decision",
  subprocess: "subprocess",
  "predefined process": "subprocess",
  document: "document",
  data: "data",
  database: "database",
  "stored data": "database",
  preparation: "preparation",
  "manual input": "manual",
  "manual operation": "manual",
  delay: "delay",
  "off-page connector": "offpage",
  "off-page reference": "offpage",
  "on-page reference": "onpage",
  start: "terminator",
  end: "terminator",
  task: "process",
};

// Visio color indexes 0–23. A drawing can replace or extend these in its color table.
const VISIO_PALETTE = [
  "#000000", "#ffffff", "#ff0000", "#00ff00", "#0000ff", "#ffff00", "#ff00ff", "#00ffff",
  "#800000", "#008000", "#000080", "#808000", "#800080", "#008080", "#c0c0c0", "#e6e6e6",
  "#cdcdcd", "#b3b3b3", "#9a9a9a", "#808080", "#666666", "#4d4d4d", "#333333", "#1a1a1a",
];

const PAINT_CELLS = ["FillForegnd", "FillBkgnd", "FillPattern", "LineColor", "LinePattern"];

const VECTOR_TYPES = new Set([
  "terminator", "process", "decision", "subprocess", "document", "data",
  "database", "preparation", "manual", "delay", "offpage", "onpage", "text",
  "lane", "bus",
]);

function xml(value) {
  return String(value).replace(/[&<>"']/g, (ch) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    "\"": "&quot;",
    "'": "&apos;",
  }[ch]));
}

function num(value) {
  if (!Number.isFinite(value)) return "0";
  return String(Math.round(value * 1000000) / 1000000);
}

function crc32(bytes) {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) {
    crc ^= bytes[i];
    for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  return (~crc) >>> 0;
}

function concat(parts) {
  let length = 0;
  for (const part of parts) length += part.length;
  const out = new Uint8Array(length);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

function u16(value) {
  const bytes = new Uint8Array(2);
  new DataView(bytes.buffer).setUint16(0, value, true);
  return bytes;
}

function u32(value) {
  const bytes = new Uint8Array(4);
  new DataView(bytes.buffer).setUint32(0, value, true);
  return bytes;
}

async function deflateRaw(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function inflateRaw(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

function zipSync(entries) {
  const encoder = new TextEncoder();
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const entry of entries) {
    const name = encoder.encode(entry.name);
    const data = entry.data;
    const stored = entry.method !== 8;
    const payload = stored ? data : entry.comp;
    const local = concat([
      u32(0x04034b50),
      u16(20),
      u16(0),
      u16(stored ? 0 : 8),
      u16(0),
      u16(0),
      u32(crc32(data)),
      u32(payload.length),
      u32(data.length),
      u16(name.length),
      u16(0),
      name,
      payload,
    ]);
    const central = concat([
      u32(0x02014b50),
      u16(20),
      u16(20),
      u16(0),
      u16(stored ? 0 : 8),
      u16(0),
      u16(0),
      u32(crc32(data)),
      u32(payload.length),
      u32(data.length),
      u16(name.length),
      u16(0),
      u16(0),
      u16(0),
      u16(0),
      u32(0),
      u32(offset),
      name,
    ]);
    locals.push(local);
    centrals.push(central);
    offset += local.length;
  }
  const central = concat(centrals);
  const end = concat([
    u32(0x06054b50),
    u16(0),
    u16(0),
    u16(entries.length),
    u16(entries.length),
    u32(central.length),
    u32(offset),
    u16(0),
  ]);
  return concat(locals.concat([central, end]));
}

async function zip(files, method) {
  const entries = [];
  for (const file of files) {
    const data = file.data instanceof Uint8Array ? file.data : new TextEncoder().encode(file.data);
    if (method === 8) entries.push({ name: file.name, data, comp: await deflateRaw(data), method: 8 });
    else entries.push({ name: file.name, data, method: 0 });
  }
  return zipSync(entries);
}

async function unzip(buffer) {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = -1;
  const scan = Math.max(0, bytes.length - 22 - 65535);
  for (let i = bytes.length - 22; i >= scan; i -= 1) {
    if (view.getUint32(i, true) === 0x06054b50) {
      end = i;
      break;
    }
  }
  if (end < 0) throw new Error("not a zip");
  const count = view.getUint16(end + 10, true);
  let central = view.getUint32(end + 16, true);
  const files = {};
  for (let n = 0; n < count; n += 1) {
    if (view.getUint32(central, true) !== 0x02014b50) throw new Error("bad zip");
    const method = view.getUint16(central + 10, true);
    const size = view.getUint32(central + 20, true);
    const nameLen = view.getUint16(central + 28, true);
    const extraLen = view.getUint16(central + 30, true);
    const commentLen = view.getUint16(central + 32, true);
    const localAt = view.getUint32(central + 42, true);
    const name = new TextDecoder().decode(bytes.subarray(central + 46, central + 46 + nameLen));
    const nameLenLocal = view.getUint16(localAt + 26, true);
    const extraLenLocal = view.getUint16(localAt + 28, true);
    const start = localAt + 30 + nameLenLocal + extraLenLocal;
    const payload = bytes.subarray(start, start + size);
    if (method === 0) files[name] = payload;
    else if (method === 8) files[name] = await inflateRaw(payload);
    else throw new Error("unsupported zip");
    central += 46 + nameLen + extraLen + commentLen;
  }
  return files;
}

function parseXml(bytes) {
  const text = new TextDecoder().decode(bytes).replace(/^\uFEFF/, "");
  const doc = new DOMParser().parseFromString(text, "application/xml");
  if (doc.documentElement && doc.documentElement.localName === "parsererror") throw new Error("xml");
  return doc;
}

function textOf(bytes) {
  return new TextDecoder().decode(bytes).replace(/^\uFEFF/, "");
}

function resolvePath(source, target) {
  if (!target) return "";
  if (target.charAt(0) === "/") return target.slice(1);
  const parts = source.split("/").slice(0, -1);
  for (const bit of target.split("/")) {
    if (bit === "..") parts.pop();
    else if (bit && bit !== ".") parts.push(bit);
  }
  return parts.join("/");
}

function relationships(bytes) {
  const doc = parseXml(bytes);
  const map = {};
  for (const node of doc.getElementsByTagNameNS("*", "Relationship")) {
    map[node.getAttribute("Id")] = node.getAttribute("Target");
  }
  return map;
}

function cellOf(shape, name) {
  for (const child of shape.children) {
    if (child.localName === "Cell" && child.getAttribute("N") === name) {
      const value = child.getAttribute("V");
      return value == null ? "" : value;
    }
  }
  return "";
}

function cellsOf(shape) {
  const cells = {};
  if (!shape) return cells;
  for (const child of shape.children) {
    if (child.localName !== "Cell") continue;
    const name = child.getAttribute("N");
    if (!name) continue;
    cells[name] = { v: child.getAttribute("V") || "", f: child.getAttribute("F") || "" };
  }
  return cells;
}

function normalizeHex(value) {
  const match = String(value || "").trim().match(/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/);
  if (!match) return "";
  const hex = match[1];
  if (hex.length === 3) return `#${hex[0]}${hex[0]}${hex[1]}${hex[1]}${hex[2]}${hex[2]}`.toLowerCase();
  return `#${hex.toLowerCase()}`;
}

function rgbHex(r, g, b) {
  const byte = (n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, "0");
  return `#${byte(r)}${byte(g)}${byte(b)}`;
}

function resolveColor(cell, table) {
  if (!cell) return "";
  const formula = `${cell.f || ""} ${cell.v || ""}`;
  const rgb = formula.match(/RGB\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*\)/i);
  if (rgb) return rgbHex(Number(rgb[1]), Number(rgb[2]), Number(rgb[3]));
  const hex = normalizeHex(cell.v);
  if (hex) return hex;
  if (/^-?\d+$/.test(cell.v || "")) return table[Number(cell.v)] || "";
  const theme = formula.match(/THEMEVAL\(\s*"[^"]*"\s*,\s*(-?\d+)\s*\)/i);
  if (theme) return table[Number(theme[1])] || "";
  return "";
}

function patternOf(cell) {
  if (!cell || cell.f === "Inh" || /^THEMEVAL/i.test(cell.f || "")) return null;
  if (!/^-?\d+$/.test(cell.v || "")) return null;
  return Number(cell.v);
}

function chroma(hex) {
  if (!hex || hex.length !== 7) return -1;
  const value = parseInt(hex.slice(1), 16);
  const r = (value >> 16) & 255;
  const g = (value >> 8) & 255;
  const b = value & 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  return max ? (max - min) / max : 0;
}

function pickFill(fore, back, pattern) {
  if (pattern != null && pattern >= 25) {
    if (!fore) return back;
    if (!back) return fore;
    return chroma(back) > chroma(fore) ? back : fore;
  }
  return fore || back;
}

function readPalette(doc) {
  const table = VISIO_PALETTE.slice();
  for (const entry of doc.getElementsByTagNameNS("*", "ColorEntry")) {
    const ix = Number(entry.getAttribute("IX"));
    const hex = normalizeHex(entry.getAttribute("RGB"));
    if (Number.isInteger(ix) && ix >= 0 && hex) table[ix] = hex;
  }
  return table;
}

function readStyles(doc) {
  const styles = {};
  for (const sheet of doc.getElementsByTagNameNS("*", "StyleSheet")) {
    const id = sheet.getAttribute("ID");
    if (!id) continue;
    styles[id] = {
      fill: sheet.getAttribute("FillStyle") || "",
      line: sheet.getAttribute("LineStyle") || "",
      cells: cellsOf(sheet),
    };
  }
  return styles;
}

function styleCells(styles, styleId, names) {
  const out = {};
  const seen = new Set();
  const follow = names[0].startsWith("Fill") ? "fill" : "line";
  let id = styleId || "";
  while (id && id !== "0" && styles[id] && !seen.has(id)) {
    seen.add(id);
    const style = styles[id];
    for (const name of names) {
      if (out[name]) continue;
      const cell = style.cells[name];
      if (cell && cell.f !== "Inh") out[name] = cell;
    }
    id = style[follow] || "";
  }
  return out;
}

function overlayCells(cells, shape, table) {
  const own = cellsOf(shape);
  for (const name of PAINT_CELLS) {
    const cell = own[name];
    if (!cell || cell.f === "Inh") continue;
    const usable = name.endsWith("Pattern") ? patternOf(cell) != null : Boolean(resolveColor(cell, table));
    if (!usable) continue;
    cells[name] = cell;
  }
}

function characterCell(shape) {
  if (!shape) return null;
  for (const section of shape.children) {
    if (section.localName !== "Section" || section.getAttribute("N") !== "Character") continue;
    for (const row of section.children) {
      if (row.localName !== "Row") continue;
      for (const cell of row.children) {
        if (cell.localName === "Cell" && cell.getAttribute("N") === "Color") {
          return { v: cell.getAttribute("V") || "", f: cell.getAttribute("F") || "" };
        }
      }
    }
  }
  return null;
}

function colorOrTheme(cell, styles, table, name) {
  const resolved = resolveColor(cell, table);
  if (resolved) return resolved;
  if (!cell || !/^THEME/i.test(cell.f || "")) return "";
  const plain = styles["0"] && styles["0"].cells[name];
  return resolveColor(plain, table);
}

function isThemed(cell) {
  if (!cell) return false;
  if (/^themed$/i.test(cell.v || "")) return true;
  return /^THEME/i.test(cell.f || "");
}

function childHex(node) {
  if (!node) return "";
  for (const child of node.children) {
    if (child.localName === "srgbClr") return normalizeHex("#" + (child.getAttribute("val") || ""));
    if (child.localName === "sysClr") return normalizeHex("#" + (child.getAttribute("lastClr") || ""));
  }
  return "";
}

function readTheme(doc) {
  if (!doc) return null;
  const scheme = {};
  const schemes = doc.getElementsByTagNameNS("*", "clrScheme");
  if (schemes[0]) {
    for (const child of schemes[0].children) {
      const color = childHex(child);
      if (color) scheme[child.localName] = color;
    }
  }
  const variations = [];
  const colorLists = doc.getElementsByTagNameNS("*", "variationClrSchemeLst");
  if (colorLists[0]) {
    for (const row of colorLists[0].children) {
      if (row.localName !== "variationClrScheme") continue;
      const colors = [];
      for (const child of row.children) {
        const color = childHex(child);
        if (color) colors.push(color);
      }
      if (colors.length) variations.push(colors);
    }
  }
  const variationStyles = [];
  const styleLists = doc.getElementsByTagNameNS("*", "variationStyleSchemeLst");
  if (styleLists[0]) {
    for (const row of styleLists[0].children) {
      if (row.localName !== "variationStyleScheme") continue;
      const styles = [];
      for (const child of row.children) {
        if (child.localName !== "varStyle") continue;
        styles.push({
          fill: Number(child.getAttribute("fillIdx")) || 0,
          line: Number(child.getAttribute("lineIdx")) || 0,
        });
      }
      variationStyles.push(styles);
    }
  }
  if (!variations.length && !scheme.accent1) return null;
  return { scheme, variations, variationStyles, colorVariation: 0, styleVariation: 0 };
}

function themeSlot(theme, index) {
  if (!theme || !Number.isFinite(index)) return "";
  const names = ["dk1", "lt1", "accent1", "accent2", "accent3", "accent4", "accent5", "accent6", "lt1"];
  if (index >= 0 && index < names.length) return theme.scheme[names[index]] || "";
  let slot = -1;
  if (index >= 200 && index <= 206) slot = index - 200;
  else if (index >= 100 && index <= 106) slot = index - 100;
  if (slot < 0) return "";
  const row = theme.variations[theme.colorVariation] || theme.variations[0] || [];
  return row[slot] || "";
}

function mixWhite(hex, whitePart) {
  const value = parseInt(hex.slice(1), 16);
  const mix = (channel) => Math.round(channel * (1 - whitePart) + 255 * whitePart);
  return rgbHex(mix((value >> 16) & 255), mix((value >> 8) & 255), mix(value & 255));
}

function shadeHex(hex, factor) {
  const value = parseInt(hex.slice(1), 16);
  const scale = (channel) => Math.round(channel * factor);
  return rgbHex(scale((value >> 16) & 255), scale((value >> 8) & 255), scale(value & 255));
}

function fillFromMatrix(theme, matrix, color) {
  if (!color) return "";
  let index = matrix == null ? 100 : matrix;
  if (index >= 100 && index <= 103) {
    const rows = theme.variationStyles[theme.styleVariation] || theme.variationStyles[0] || [];
    const item = rows[index - 100];
    index = item ? item.fill : 4;
  }
  if (index === 1 || index === 2) return "#ffffff";
  if (index === 3) return mixWhite(color, 0.9);
  if (index === 5) return shadeHex(color, 0.75);
  return color;
}

function luminanceOf(hex) {
  const value = parseInt(hex.slice(1), 16);
  const r = (value >> 16) & 255;
  const g = (value >> 8) & 255;
  const b = value & 255;
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
}

function contrastInk(fill, ink) {
  if (!fill || !ink || fill.length !== 7 || ink.length !== 7) return ink;
  if (Math.abs(luminanceOf(fill) - luminanceOf(ink)) >= 0.166) return ink;
  return luminanceOf(fill) <= 0.729 ? "#ffffff" : "#1c1915";
}

const QUICK_NAMES = [
  "QuickStyleFillColor", "QuickStyleLineColor", "QuickStyleFontColor",
  "QuickStyleFillMatrix", "QuickStyleLineMatrix", "VariationColorIndex", "VariationStyleIndex",
];

function quickFrom(shape, masterShape, styles, fillStyle) {
  const out = {};
  function take(source) {
    const cells = source && source.cells ? source.cells : cellsOf(source);
    for (const name of QUICK_NAMES) {
      const cell = cells[name];
      if (!cell || cell.f === "Inh" || !/^-?\d+$/.test(cell.v || "")) continue;
      out[name] = Number(cell.v);
    }
  }
  const seen = new Set();
  const chain = [];
  let id = fillStyle || "";
  while (id && styles[id] && !seen.has(id)) {
    seen.add(id);
    chain.push(styles[id]);
    id = styles[id].fill || "";
  }
  for (let index = chain.length - 1; index >= 0; index -= 1) take(chain[index]);
  take(masterShape);
  take(shape);
  return out;
}

function variationOf(value, pageValue) {
  if (value == null || value === 65534) return pageValue || 0;
  return value;
}

function plainCell(shape, name) {
  if (!shape) return "";
  for (const child of shape.children) {
    if (child.localName === "Cell" && child.getAttribute("N") === name && child.getAttribute("F") !== "Inh") {
      return child.getAttribute("V") || "";
    }
  }
  return "";
}

function sectionValue(shape, sectionName, cellName) {
  if (!shape) return "";
  for (const section of shape.children) {
    if (section.localName !== "Section" || section.getAttribute("N") !== sectionName) continue;
    for (const row of section.children) {
      if (row.localName !== "Row") continue;
      for (const cell of row.children) {
        if (cell.localName === "Cell" && cell.getAttribute("N") === cellName && cell.getAttribute("F") !== "Inh") {
          return cell.getAttribute("V") || "";
        }
      }
    }
  }
  return "";
}

function paintFrom(shape, masterShape, styles, table, theme) {
  const fillStyle = (shape && shape.getAttribute("FillStyle"))
    || (masterShape && masterShape.getAttribute("FillStyle"))
    || (styles["3"] ? "3" : "");
  const lineStyle = (shape && shape.getAttribute("LineStyle"))
    || (masterShape && masterShape.getAttribute("LineStyle"))
    || (styles["3"] ? "3" : "");
  const cells = {
    ...styleCells(styles, fillStyle, ["FillForegnd", "FillBkgnd", "FillPattern"]),
    ...styleCells(styles, lineStyle, ["LineColor", "LinePattern"]),
  };
  overlayCells(cells, masterShape, table);
  overlayCells(cells, shape, table);
  const pattern = patternOf(cells.FillPattern);
  const linePattern = patternOf(cells.LinePattern);
  let fore = colorOrTheme(cells.FillForegnd, styles, table, "FillForegnd");
  const back = colorOrTheme(cells.FillBkgnd, styles, table, "FillBkgnd");
  let line = colorOrTheme(cells.LineColor, styles, table, "LineColor");
  const inkCell = characterCell(shape) || characterCell(masterShape);
  let ink = resolveColor(inkCell, table);
  if (theme && theme.scheme) {
    const quick = quickFrom(shape, masterShape, styles, fillStyle);
    const local = {
      ...theme,
      colorVariation: variationOf(quick.VariationColorIndex, theme.colorVariation),
      styleVariation: variationOf(quick.VariationStyleIndex, theme.styleVariation),
    };
    if (!resolveColor(cells.FillForegnd, table) && isThemed(cells.FillForegnd) && pattern !== 0) {
      const color = themeSlot(local, quick.QuickStyleFillColor != null ? quick.QuickStyleFillColor : 100);
      const filled = fillFromMatrix(local, quick.QuickStyleFillMatrix != null ? quick.QuickStyleFillMatrix : 100, color);
      if (filled) fore = filled;
    }
    if (!resolveColor(cells.LineColor, table) && isThemed(cells.LineColor) && linePattern !== 0) {
      const color = themeSlot(local, quick.QuickStyleLineColor != null ? quick.QuickStyleLineColor : 100);
      if (color) line = color;
    }
    if (!ink || isThemed(inkCell)) {
      const color = themeSlot(local, quick.QuickStyleFontColor != null ? quick.QuickStyleFontColor : 100);
      if (color) ink = color;
    }
    if (pattern !== 0 && fore && ink) ink = contrastInk(fore, ink);
  }
  return {
    fill: pattern === 0 ? "" : pickFill(fore, back, pattern),
    noFill: pattern === 0,
    line: linePattern === 0 ? "" : line,
    noLine: linePattern === 0,
    dashed: linePattern != null && linePattern >= 2,
    ink,
  };
}

function shapeArea(shape) {
  return Math.abs(numberOr(cellOf(shape, "Width"), 0)) * Math.abs(numberOr(cellOf(shape, "Height"), 0));
}

function paintOf(shape, masterShape, styles, table, masterShapes, theme) {
  const paint = paintFrom(shape, masterShape, styles, table, theme);
  if (paint.fill || paint.noFill) return paint;
  let best = null;
  let bestArea = 0;
  for (const child of shape.getElementsByTagNameNS("*", "Shape")) {
    const childMaster = masterShapes[child.getAttribute("Master") || ""] || null;
    const childPaint = paintFrom(child, childMaster, styles, table, theme);
    const area = shapeArea(child);
    if (childPaint.fill && area > bestArea) {
      best = childPaint;
      bestArea = area;
    }
  }
  if (!best) return paint;
  return { ...paint, fill: best.fill, noFill: false, ink: paint.ink || best.ink };
}

function geometryRows(shape) {
  const rows = [];
  if (!shape) return rows;
  for (const section of shape.children) {
    if (section.localName !== "Section" || section.getAttribute("N") !== "Geometry") continue;
    for (const row of section.children) {
      if (row.localName === "Row") rows.push(row);
    }
  }
  return rows;
}

function rowPoint(row) {
  const kind = row.getAttribute("T") || "";
  if (kind.indexOf("Rel") !== 0) return null;
  let x = NaN;
  let y = NaN;
  for (const cell of row.children) {
    if (cell.localName !== "Cell") continue;
    if (cell.getAttribute("N") === "X") x = Number(cell.getAttribute("V"));
    if (cell.getAttribute("N") === "Y") y = Number(cell.getAttribute("V"));
  }
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  return { x, y };
}

function isDiamond(rows) {
  const points = rows.map(rowPoint).filter(Boolean);
  if (points.length < 4) return false;
  const hit = (x, y) => points.some((point) => Math.abs(point.x - x) < 0.08 && Math.abs(point.y - y) < 0.08);
  return hit(0.5, 1) && hit(1, 0.5) && hit(0.5, 0) && hit(0, 0.5);
}

function typeFromGeometry(shape) {
  const rows = geometryRows(shape);
  if (!rows.length) return "";
  if (rows.some((row) => row.getAttribute("T") === "Ellipse")) return "terminator";
  if (rows.some((row) => row.getAttribute("T") === "EllipticalArcTo")) return "database";
  if (isDiamond(rows)) return "decision";
  return "process";
}

function relId(node) {
  if (!node) return "";
  return node.getAttributeNS(REL_NS, "id") || node.getAttribute("r:id") || node.getAttribute("Id") || "";
}

async function readMasterShapes(files, mastersName) {
  const found = {};
  const images = {};
  const relsName = mastersName.replace(/[^/]+$/, "_rels/") + "masters.xml.rels";
  if (!files[mastersName] || !files[relsName]) return { shapes: found, images };
  const rels = relationships(files[relsName]);
  const doc = parseXml(files[mastersName]);
  for (const master of doc.getElementsByTagNameNS("*", "Master")) {
    const id = master.getAttribute("ID");
    if (!id) continue;
    let target = "";
    for (const child of master.children) {
      if (child.localName === "Rel") target = rels[relId(child)] || "";
    }
    if (!target) continue;
    const path = resolvePath(mastersName, target);
    if (!files[path]) continue;
    const masterDoc = parseXml(files[path]);
    const shapesNode = [...masterDoc.documentElement.children].find((node) => node.localName === "Shapes");
    const masterShape = shapesNode && [...shapesNode.children].find((node) => node.localName === "Shape");
    if (!masterShape) continue;
    found[id] = masterShape;
    const masterRelsName = path.replace(/[^/]+$/, "_rels/") + path.split("/").pop() + ".rels";
    const masterRels = files[masterRelsName] ? relationships(files[masterRelsName]) : {};
    const href = await embeddedImage(masterShape, files, path, masterRels);
    if (href) images[id] = href;
  }
  return { shapes: found, images };
}

function userValue(shape, rowName) {
  for (const section of shape.children) {
    if (section.localName !== "Section" || section.getAttribute("N") !== "User") continue;
    for (const row of section.children) {
      if (row.localName !== "Row" || row.getAttribute("N") !== rowName) continue;
      for (const cell of row.children) {
        if (cell.getAttribute("N") === "Value") return cell.getAttribute("V") || "";
      }
    }
  }
  return "";
}

function directText(shape) {
  for (const child of shape.children) {
    if (child.localName === "Text") return child.textContent.replace(/\u00a0/g, " ").replace(/\r/g, "").trim();
  }
  return "";
}

function hasEllipse(shape) {
  for (const section of shape.children) {
    if (section.localName !== "Section" || section.getAttribute("N") !== "Geometry") continue;
    for (const row of section.children) {
      if (row.getAttribute("T") === "Ellipse") return true;
    }
  }
  return false;
}

const AREI_NAMES = {
  aardinrichting: "arei-earth",
  automaat: "arei-breaker",
  differentieel: "arei-rcd",
  differentieelschakelaar: "arei-rcd",
  "stopcontact met contact voor beschermgeleider": "arei-socket-pe-child",
  "stopcontact met beschermgeleider en kinderbeveiliging": "arei-socket-pe-child",
  "enkelpolige vertraagde schakelaar": "arei-switch-delay",
  verlichtingstoestel: "arei-light",
  "enkelpolige wisselschakelaar": "arei-switch-two-way",
  "leiding in wand": "arei-line-inwall",
  "leiding in buis": "arei-line-conduit",
  wandverlichtingstoestel: "arei-light-wall",
  bel: "arei-bell",
  drukknop: "arei-push",
  boiler: "arei-boiler",
  "algemeen symbool huishoudelijk toestel": "arei-appliance",
  koelkast: "arei-fridge",
  kookfornuis: "arei-cooker",
  droogkast: "arei-dryer",
  wasmachine: "arei-washer",
  microgolfoven: "arei-microwave",
  transformator: "arei-transformer",
  "eenfasige wisselstroom": "arei-ac1",
  "waterdicht stopcontact": "arei-socket-h",
  "kwh-teller": "arei-meter",
};

function plainName(value) {
  return String(value || "").toLowerCase().replace(/\.\d+$/, "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();
}

function typeFromName(value) {
  const raw = plainName(value);
  if (!raw) return "";
  if (VISIO_NAMES[raw]) return VISIO_NAMES[raw];
  if (AREI_NAMES[raw]) return AREI_NAMES[raw];
  if (raw.includes("stopcontact")) return "arei-socket";
  if (raw.includes("schakelaar")) return "arei-switch";
  if (raw.includes("verlicht")) return "arei-light";
  if (raw.includes("leiding") || raw.includes("kabel")) return "arei-line";
  return "";
}

function typeFromShape(shape, master) {
  const stored = userValue(shape, "MisioType");
  if (stored) return stored;
  const masterName = master && typeof master === "object" ? master.name : master;
  const masterTitle = master && typeof master === "object" ? master.title : "";
  const named = typeFromName(shape.getAttribute("NameU") || "")
    || typeFromName(shape.getAttribute("Name") || "")
    || typeFromName(masterTitle)
    || typeFromName(masterName);
  if (named) return named;
  if (hasEllipse(shape)) return "terminator";
  return "";
}

function gatheredText(shape) {
  const lines = [];
  for (const node of shape.getElementsByTagNameNS("*", "Text")) {
    const text = node.textContent.replace(/\u00a0/g, " ").replace(/\r/g, "").trim();
    if (text) lines.push(text);
  }
  return lines.join("\n");
}

function numberOr(value, fallback) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function toPixel(pageWidth, pageHeight, x, y) {
  return { x: x * PX_PER_INCH, y: (pageHeight - y) * PX_PER_INCH };
}

function inherited(shape, masterShape, name) {
  const own = cellOf(shape, name);
  if (own !== "") return own;
  return masterShape ? cellOf(masterShape, name) : "";
}

function setNumber(shape, name) {
  const text = cellOf(shape, name);
  if (text === "") return null;
  const parsed = Number(text);
  return Number.isFinite(parsed) ? parsed : null;
}

function flipped(shape, masterShape, name) {
  const own = cellOf(shape, name);
  const value = own !== "" ? own : (masterShape ? cellOf(masterShape, name) : "");
  return value === "1";
}

function dataImage(bytes) {
  if (!bytes || bytes.length < 8 || bytes.length > 900000) return "";
  let mime = "";
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) mime = "image/png";
  else if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) mime = "image/jpeg";
  else return "";
  let binary = "";
  for (let index = 0; index < bytes.length; index += 0x8000) {
    binary += String.fromCharCode.apply(null, bytes.subarray(index, index + 0x8000));
  }
  return `data:${mime};base64,${btoa(binary)}`;
}

function loadImage(url) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("image"));
    image.src = url;
  });
}

async function bitmapHref(bytes) {
  const direct = dataImage(bytes);
  if (direct) return direct;
  if (!bytes || bytes.length < 54 || bytes.length > 900000 || typeof document === "undefined") return "";
  if (bytes[0] !== 0x42 || bytes[1] !== 0x4d) return "";
  const blob = new Blob([bytes], { type: "image/bmp" });
  const url = URL.createObjectURL(blob);
  try {
    const image = await loadImage(url);
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, image.naturalWidth);
    canvas.height = Math.max(1, image.naturalHeight);
    canvas.getContext("2d").drawImage(image, 0, 0);
    const href = canvas.toDataURL("image/png");
    return href.startsWith("data:image/png") && href.length <= 1200000 ? href : "";
  } catch (error) {
    return "";
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function embeddedImage(shape, files, pageFile, rels) {
  if (!shape || !files || !pageFile || !rels) return "";
  for (const foreign of shape.getElementsByTagNameNS("*", "ForeignData")) {
    let rel = "";
    for (const child of foreign.children) {
      if (child.localName === "Rel") rel = relId(child);
    }
    const target = rels[rel];
    if (!target) continue;
    const href = await bitmapHref(files[resolvePath(pageFile, target)]);
    if (href) return href;
  }
  return "";
}

function quarterTurn(radians) {
  if (!Number.isFinite(radians)) return 0;
  const deg = ((radians * 180 / Math.PI) % 360 + 360) % 360;
  let best = 0;
  let error = 360;
  for (const turn of [0, 90, 180, 270]) {
    const delta = Math.min(Math.abs(deg - turn), 360 - Math.abs(deg - turn));
    if (delta < error) {
      best = turn;
      error = delta;
    }
  }
  return error <= 20 ? best : 0;
}

function arrowValue(shape, masterShape, name) {
  const text = inherited(shape, masterShape, name);
  if (!/^-?\d+(\.\d+)?$/.test(text)) return null;
  return Number(text);
}

function readMasters(bytes) {
  const doc = parseXml(bytes);
  const masters = {};
  const connectorIds = new Set();
  for (const master of doc.getElementsByTagNameNS("*", "Master")) {
    const id = master.getAttribute("ID");
    if (!id) continue;
    const name = master.getAttribute("NameU") || master.getAttribute("Name") || "";
    const title = master.getAttribute("Name") || name;
    let width = NaN;
    let height = NaN;
    for (const sheet of master.children) {
      if (sheet.localName !== "PageSheet") continue;
      width = numberOr(cellOf(sheet, "PageWidth"), width);
      height = numberOr(cellOf(sheet, "PageHeight"), height);
    }
    masters[id] = { name, title, width, height };
    if (/connector|verbindingslijn/i.test(name)) connectorIds.add(id);
  }
  return { masters, connectorIds };
}

function localOnParent(shape, localX, localY) {
  const width = Math.abs(numberOr(cellOf(shape, "Width"), 0));
  const height = Math.abs(numberOr(cellOf(shape, "Height"), 0));
  const pinX = numberOr(cellOf(shape, "PinX"), 0);
  const pinY = numberOr(cellOf(shape, "PinY"), 0);
  const locPinX = numberOr(cellOf(shape, "LocPinX"), width / 2);
  const locPinY = numberOr(cellOf(shape, "LocPinY"), height / 2);
  const angle = numberOr(cellOf(shape, "Angle"), 0);
  let x = localX - locPinX;
  let y = localY - locPinY;
  if (cellOf(shape, "FlipX") === "1") x = -x;
  if (cellOf(shape, "FlipY") === "1") y = -y;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  return { x: pinX + x * cos - y * sin, y: pinY + x * sin + y * cos };
}

function chainToPage(chain, localX, localY) {
  let point = { x: localX, y: localY };
  for (let index = chain.length - 1; index >= 0; index -= 1) {
    point = localOnParent(chain[index], point.x, point.y);
  }
  return point;
}

function rowCell(row, name) {
  for (const cell of row.children) {
    if (cell.localName === "Cell" && cell.getAttribute("N") === name) {
      return { v: cell.getAttribute("V") || "", f: cell.getAttribute("F") || "" };
    }
  }
  return { v: "", f: "" };
}

function rowNumber(row, name, width, height) {
  const cell = rowCell(row, name);
  if (cell.v !== "") {
    const value = Number(cell.v);
    if (Number.isFinite(value)) return value;
  }
  const widthMatch = cell.f.match(/^Width\*([+-]?\d+(?:\.\d+)?)$/);
  if (widthMatch) return width * Number(widthMatch[1]);
  const heightMatch = cell.f.match(/^Height\*([+-]?\d+(?:\.\d+)?)$/);
  if (heightMatch) return height * Number(heightMatch[1]);
  return NaN;
}

function parsePolyline(formula, width, height) {
  const match = String(formula || "").match(/POLYLINE\s*\(([^)]*)\)/i);
  if (!match) return [];
  const nums = match[1].split(",").map((part) => Number(part.trim())).filter((value) => Number.isFinite(value));
  if (nums.length < 4) return [];
  const relative = nums[1] === 0;
  const points = [];
  for (let index = 2; index + 1 < nums.length; index += 2) {
    const x = nums[index];
    const y = nums[index + 1];
    points.push(relative ? { x: x * width, y: y * height } : { x, y });
  }
  return points;
}

function lineSections(shape) {
  const sections = [];
  for (const section of shape.children) {
    if (section.localName !== "Section" || section.getAttribute("N") !== "Geometry") continue;
    let noLine = false;
    let noFill = false;
    const rows = [];
    for (const child of section.children) {
      if (child.localName === "Cell" && child.getAttribute("N") === "NoLine" && child.getAttribute("V") === "1") noLine = true;
      if (child.localName === "Cell" && child.getAttribute("N") === "NoFill" && child.getAttribute("V") === "1") noFill = true;
      if (child.localName === "Row") rows.push(child);
    }
    if (!noLine && rows.length) sections.push({ rows, noFill });
  }
  const lines = sections.filter((section) => section.noFill);
  return (lines.length ? lines : sections).map((section) => section.rows);
}

function sectionLocals(shape, rows) {
  const width = Math.abs(numberOr(cellOf(shape, "Width"), 0));
  const height = Math.abs(numberOr(cellOf(shape, "Height"), 0));
  const points = [];
  for (const row of rows) {
    const kind = row.getAttribute("T") || "";
    if (kind === "PolylineTo") {
      const cell = rowCell(row, "A");
      points.push(...parsePolyline(cell.f || cell.v, width, height));
    }
    const x = rowNumber(row, "X", width, height);
    const y = rowNumber(row, "Y", width, height);
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    const relative = kind.indexOf("Rel") === 0;
    points.push(relative ? { x: x * width, y: y * height } : { x, y });
  }
  return points;
}

function geometryChain(shape, ancestors) {
  const chain = ancestors.concat([shape]);
  let best = null;
  for (const rows of lineSections(shape)) {
    const local = sectionLocals(shape, rows);
    if (!best || local.length > best.local.length) best = { chain, local };
  }
  if (best && best.local.length >= 2) return best;
  for (const child of shape.children) {
    const shapes = child.localName === "Shapes"
      ? [...child.children].filter((node) => node.localName === "Shape")
      : child.localName === "Shape" ? [child] : [];
    for (const grand of shapes) {
      const found = geometryChain(grand, chain);
      if (found && (!best || found.local.length > best.local.length)) best = found;
    }
  }
  return best && best.local.length >= 2 ? best : null;
}

function routeHasBend(points) {
  if (!points || points.length < 3) return false;
  const a = points[0];
  const b = points[points.length - 1];
  const span = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  for (let index = 1; index < points.length - 1; index += 1) {
    const point = points[index];
    const dist = Math.abs((b.x - a.x) * (a.y - point.y) - (a.x - point.x) * (b.y - a.y)) / span;
    if (dist > 3) return true;
  }
  return false;
}

function orientRoute(points, x1, y1, x2, y2) {
  if (!points || points.length < 2) return points || [];
  const first = points[0];
  const begin = Math.hypot(first.x - x1, first.y - y1);
  const end = Math.hypot(first.x - x2, first.y - y2);
  return end + 1 < begin ? points.slice().reverse() : points;
}

function connectorRoute(shape, pageWidth, pageHeight) {
  const found = geometryChain(shape, []);
  if (!found) return [];
  const pixels = [];
  for (const local of found.local) {
    const page = chainToPage(found.chain, local.x, local.y);
    const point = toPixel(pageWidth, pageHeight, page.x, page.y);
    const last = pixels[pixels.length - 1];
    if (!last || Math.hypot(last.x - point.x, last.y - point.y) > 0.5) {
      pixels.push({ x: Math.round(point.x * 10) / 10, y: Math.round(point.y * 10) / 10 });
    }
  }
  return pixels;
}

async function readPage(bytes, pageWidth, pageHeight, catalog, theme) {
  const prefix = (theme && theme.prefix) || "";
  const doc = parseXml(bytes);
  const root = doc.documentElement;
  const masters = (catalog && catalog.masters) || {};
  const connectorIds = (catalog && catalog.connectorIds) || new Set();
  const table = (theme && theme.table) || VISIO_PALETTE;
  const styles = (theme && theme.styles) || {};
  const masterShapes = (theme && theme.masterShapes) || {};
  const shapes = [];
  const oneD = [];
  const topOf = {};
  const shapesNode = [...root.children].find((node) => node.localName === "Shapes");
  function indexShape(shape, topId) {
    const id = shape.getAttribute("ID");
    if (id) topOf[id] = topId;
    // A symbol is a group. Visio glues a wire to a shape inside that group,
    // and those shapes sit under a Shapes element, not directly on the group.
    for (const child of shape.getElementsByTagNameNS("*", "Shape")) {
      const childId = child.getAttribute("ID");
      if (childId) topOf[childId] = topId;
    }
  }
  for (const shape of shapesNode ? [...shapesNode.children] : []) {
    if (shape.localName !== "Shape") continue;
    if (shape.getAttribute("Type") === "Guide") continue;
    const rawId = shape.getAttribute("ID") || String(shapes.length + oneD.length + 1);
    const id = prefix + rawId;
    indexShape(shape, id);
    const masterId = shape.getAttribute("Master") || "";
    const master = masters[masterId] || null;
    const masterShape = masterShapes[masterId] || null;
    const pinX = numberOr(cellOf(shape, "PinX"), NaN);
    const pinY = numberOr(cellOf(shape, "PinY"), NaN);
    if (!Number.isFinite(pinX) || !Number.isFinite(pinY)) continue;
    let width = setNumber(shape, "Width");
    let height = setNumber(shape, "Height");
    const usedMasterSize = width == null || height == null;
    if (width == null && masterShape) width = setNumber(masterShape, "Width");
    if (height == null && masterShape) height = setNumber(masterShape, "Height");
    if (width == null && master && Number.isFinite(master.width)) width = master.width;
    if (height == null && master && Number.isFinite(master.height)) height = master.height;
    if (width == null) width = 0.4;
    if (height == null) height = 0.3;
    width = Math.abs(width);
    height = Math.abs(height);
    let locX = setNumber(shape, "LocPinX");
    let locY = setNumber(shape, "LocPinY");
    if (locX == null && usedMasterSize && masterShape) locX = setNumber(masterShape, "LocPinX");
    if (locY == null && usedMasterSize && masterShape) locY = setNumber(masterShape, "LocPinY");
    if (locX == null) locX = width / 2;
    if (locY == null) locY = height / 2;
    const ownAngle = cellOf(shape, "Angle");
    const angle = ownAngle !== "" ? numberOr(ownAngle, 0) : numberOr(masterShape ? cellOf(masterShape, "Angle") : "", 0);
    const turn = quarterTurn(angle);
    const center = toPixel(pageWidth, pageHeight, pinX - locX + width / 2, pinY - locY + height / 2);
    const named = typeFromShape(shape, master);
    const text = gatheredText(shape);
    const paint = paintOf(shape, masterShape, styles, table, masterShapes, theme);
    if (paint.fill && luminanceOf(paint.fill) >= 0.94 && (!paint.line || luminanceOf(paint.line) >= 0.9)) {
      paint.fill = "";
      paint.line = "";
      paint.noFill = true;
      paint.noLine = true;
    }
    let type = named || typeFromGeometry(shape) || typeFromGeometry(masterShape) || "";
    if (!type) type = !master && text ? "text" : "process";
    if (!named && paint.noFill && paint.noLine && text) type = "text";
    const box = {
      id,
      type,
      x: center.x - (width * PX_PER_INCH) / 2,
      y: center.y - (height * PX_PER_INCH) / 2,
      w: Math.max(1, width * PX_PER_INCH),
      h: Math.max(1, height * PX_PER_INCH),
      rotation: turn,
      text,
      bare: type === "text",
      fill: paint.fill,
      line: paint.line,
      ink: paint.ink,
      noFill: paint.noFill,
      noLine: paint.noLine,
      dashed: paint.dashed,
    };
    if (flipped(shape, masterShape, "FlipX")) box.flipX = true;
    if (flipped(shape, masterShape, "FlipY")) box.flipY = true;
    const ownPicture = await embeddedImage(shape, theme && theme.files, theme && theme.pageFile, theme && theme.pageRels);
    const masterPicture = theme && theme.masterImages ? theme.masterImages[masterId] : "";
    const picture = ownPicture || masterPicture || "";
    if (picture) box.image = picture;
    const weightText = plainCell(shape, "LineWeight") || (masterShape ? plainCell(masterShape, "LineWeight") : "");
    const weightInches = Number(weightText);
    if (Number.isFinite(weightInches) && weightInches > 0) {
      const px = Math.round(weightInches * PX_PER_INCH * 10) / 10;
      if (px >= 0.75 && px <= 8 && Math.abs(px - 1.5) > 0.35) box.weight = px;
    }
    const vertical = plainCell(shape, "VerticalAlign") || plainCell(masterShape, "VerticalAlign");
    if (vertical === "0") box.valign = "top";
    else if (vertical === "2") box.valign = "bottom";
    const horizontal = sectionValue(shape, "Paragraph", "HorzAlign") || sectionValue(masterShape, "Paragraph", "HorzAlign");
    const sizeText = sectionValue(shape, "Character", "Size") || sectionValue(masterShape, "Character", "Size");
    const fontSize = Number(sizeText);
    if (Number.isFinite(fontSize) && fontSize > 0) box.fontSize = Math.round(fontSize * PX_PER_INCH);
    if (horizontal === "0" || (!horizontal && type === "text")) box.halign = "left";
    else if (horizontal === "2") box.halign = "right";
    const offset = numberOr(userValue(shape, "TopLeftOffset") || (masterShape ? userValue(masterShape, "TopLeftOffset") : ""), 0);
    if (offset > 0.02 && type !== "text") {
      const corner = offset * PX_PER_INCH;
      box.radius = Math.min(box.w / 2, box.h / 2, corner);
    }
    const connector = cellOf(shape, "BeginX") !== "" || connectorIds.has(shape.getAttribute("Master") || "") || cellOf(shape, "ObjType") === "2";
    if (connector) {
      const begin = toPixel(pageWidth, pageHeight, numberOr(cellOf(shape, "BeginX"), pinX), numberOr(cellOf(shape, "BeginY"), pinY));
      const end = toPixel(pageWidth, pageHeight, numberOr(cellOf(shape, "EndX"), pinX), numberOr(cellOf(shape, "EndY"), pinY));
      oneD.push({
        ...box,
        x1: begin.x,
        y1: begin.y,
        x2: end.x,
        y2: end.y,
        beginArrow: arrowValue(shape, masterShape, "BeginArrow"),
        endArrow: arrowValue(shape, masterShape, "EndArrow"),
        route: connectorRoute(shape, pageWidth, pageHeight),
      });
    } else shapes.push(box);
  }
  const links = [];
  const connects = [...root.children].find((node) => node.localName === "Connects");
  const bySheet = {};
  const wireIds = new Set(oneD.map((line) => line.id));
  for (const node of connects ? [...connects.children] : []) {
    if (node.localName !== "Connect") continue;
    const from = topOf[node.getAttribute("FromSheet")] || node.getAttribute("FromSheet");
    const to = topOf[node.getAttribute("ToSheet")] || node.getAttribute("ToSheet");
    if (!from || !wireIds.has(from) || !to || wireIds.has(to)) continue;
    if (!bySheet[from]) bySheet[from] = {};
    const cell = node.getAttribute("FromCell") || "";
    bySheet[from][/begin/i.test(cell) ? "fromId" : "toId"] = to;
  }
  for (const line of oneD) {
    const glued = bySheet[line.id] || {};
    let fromId = glued.fromId || "";
    let toId = glued.toId || "";
    let x1 = line.x1;
    let y1 = line.y1;
    let x2 = line.x2;
    let y2 = line.y2;
    let ends = "";
    if (line.beginArrow != null || line.endArrow != null) {
      const begin = line.beginArrow > 0;
      const end = line.endArrow > 0;
      if (begin && !end) {
        fromId = glued.toId || "";
        toId = glued.fromId || "";
        x1 = line.x2;
        y1 = line.y2;
        x2 = line.x1;
        y2 = line.y1;
        ends = "end";
      } else if (begin && end) ends = "both";
      else if (end) ends = "end";
      else ends = "none";
    }
    const link = {
      id: line.id,
      fromId,
      toId,
      text: line.text,
      color: line.line,
      dashed: line.dashed,
      weight: line.weight,
      x1,
      y1,
      x2,
      y2,
    };
    if (ends) link.ends = ends;
    const routed = orientRoute(line.route, x1, y1, x2, y2);
    if (routeHasBend(routed)) link.points = routed;
    links.push(link);
  }
  return { shapes, connectors: links };
}

function fitForeign(shapes, connectors) {
  const widths = shapes.filter((shape) => shape.type !== "text").map((shape) => Math.min(shape.w, shape.h)).filter((size) => size > 1).sort((a, b) => a - b);
  if (!widths.length) return;
  const median = widths[Math.floor(widths.length / 2)];
  if (median >= 56) return;
  const scale = 72 / median;
  for (const shape of shapes) {
    shape.x *= scale;
    shape.y *= scale;
    shape.w *= scale;
    shape.h *= scale;
  }
  for (const connector of connectors) {
    connector.x1 *= scale;
    connector.y1 *= scale;
    connector.x2 *= scale;
    connector.y2 *= scale;
    if (Array.isArray(connector.points)) {
      for (const point of connector.points) {
        point.x *= scale;
        point.y *= scale;
      }
    }
  }
}

function misioFromDoc(doc) {
  for (const node of doc.getElementsByTagNameNS("*", "SolutionXML")) {
    if (node.getAttribute("Name") !== "Misio") continue;
    const text = node.textContent.trim();
    if (text.charAt(0) === "{") return text;
  }
  return "";
}

async function read(buffer) {
  const files = await unzip(buffer);
  const names = Object.keys(files);
  const documentName = names.find((name) => /(^|\/)document\.xml$/.test(name));
  if (!documentName) throw new Error("document");
  const documentDoc = parseXml(files[documentName]);
  const misio = misioFromDoc(documentDoc);
  const table = readPalette(documentDoc);
  const styles = readStyles(documentDoc);
  let theme = null;
  let pagesName = "";
  const docRelsName = documentName.replace(/[^/]+$/, "_rels/") + "document.xml.rels";
  if (files[docRelsName]) {
    const rels = relationships(files[docRelsName]);
    const target = Object.values(rels).find((item) => /pages\.xml$/.test(item || ""));
    if (target) pagesName = resolvePath(documentName, target);
    const themeTarget = Object.values(rels).find((item) => /theme\d*\.xml$/i.test(item || ""));
    if (themeTarget) {
      const themeFile = resolvePath(documentName, themeTarget);
      if (files[themeFile]) theme = readTheme(parseXml(files[themeFile]));
    }
  }
  if (!pagesName) pagesName = names.find((name) => /pages\.xml$/.test(name)) || "";
  const pageInfos = [];
  if (pagesName && files[pagesName]) {
    const pagesDoc = parseXml(files[pagesName]);
    const pagesRelsName = pagesName.replace(/[^/]+$/, "_rels/") + "pages.xml.rels";
    const rels = files[pagesRelsName] ? relationships(files[pagesRelsName]) : {};
    for (const page of pagesDoc.getElementsByTagNameNS("*", "Page")) {
      let width = 11;
      let height = 8.5;
      let rel = "";
      let colorVariation = 0;
      let styleVariation = 0;
      for (const child of page.children) {
        if (child.localName === "PageSheet") {
          width = numberOr(cellOf(child, "PageWidth"), width);
          height = numberOr(cellOf(child, "PageHeight"), height);
          const colorIndex = setNumber(child, "VariationColorIndex");
          const styleIndex = setNumber(child, "VariationStyleIndex");
          if (colorIndex != null && colorIndex !== 65534) colorVariation = colorIndex;
          if (styleIndex != null && styleIndex !== 65534) styleVariation = styleIndex;
        }
        if (child.localName === "Rel") rel = relId(child);
      }
      const target = rels[rel] || "";
      const file = target ? resolvePath(pagesName, target) : "";
      if (file && files[file] && /page\d*\.xml$/.test(file) && !/pages\.xml$/.test(file)) {
        const name = page.getAttribute("Name") || page.getAttribute("NameU") || "";
        pageInfos.push({ width, height, file, name, colorVariation, styleVariation });
      }
    }
  }
  if (!pageInfos.length) {
    for (const name of names) {
      if (/page\d+\.xml$/.test(name)) pageInfos.push({ width: 11, height: 8.5, file: name, name: "" });
    }
  }
  const mastersName = names.find((name) => /masters\.xml$/.test(name) && !name.includes("_rels"));
  const catalog = mastersName && files[mastersName] ? readMasters(files[mastersName]) : { masters: {}, connectorIds: new Set() };
  const mastersRead = mastersName && files[mastersName]
    ? await readMasterShapes(files, mastersName)
    : { shapes: {}, images: {} };
  const masterShapes = mastersRead.shapes;
  const masterImages = mastersRead.images;
  const sheets = [];
  for (let index = 0; index < pageInfos.length; index += 1) {
    const info = pageInfos[index];
    const relsName = info.file.replace(/[^/]+$/, "_rels/") + info.file.split("/").pop() + ".rels";
    const page = await readPage(files[info.file], info.width, info.height, catalog, {
      table,
      styles,
      masterShapes,
      masterImages,
      prefix: "",
      ...(theme ? {
        ...theme,
        colorVariation: info.colorVariation || 0,
        styleVariation: info.styleVariation || 0,
      } : {}),
      files,
      pageFile: info.file,
      pageRels: files[relsName] ? relationships(files[relsName]) : {},
    });
    if (!misio) fitForeign(page.shapes, page.connectors);
    sheets.push({
      name: info.name || ("Page " + (index + 1)),
      shapes: page.shapes,
      connectors: page.connectors,
    });
  }
  const first = sheets[0] || { shapes: [], connectors: [] };
  return {
    misio,
    pages: Math.max(sheets.length, 1),
    shapes: first.shapes || [],
    connectors: first.connectors || [],
    sheets,
  };
}

function cdata(value) {
  return "<![CDATA[" + String(value).replace(/]]>/g, "]]]]><![CDATA[>") + "]]>";
}

function cell(name, value, formula) {
  return `<Cell N="${name}" V="${xml(value)}"${formula ? ` F="${xml(formula)}"` : ""}/>`;
}

function section(noFill, rows) {
  return `<Section N="Geometry" IX="0"><Cell N="NoFill" V="${noFill}"/><Cell N="NoLine" V="0"/>${rows}</Section>`;
}

function relPoint(type, index, x, y) {
  return `<Row T="${type}" IX="${index}"><Cell N="X" V="${num(x)}"/><Cell N="Y" V="${num(y)}"/></Row>`;
}

function relLoop(points) {
  return points.map((point, index) => relPoint(index ? "RelLineTo" : "RelMoveTo", index + 1, point[0], point[1])).join("");
}

function geometryFor(type, width, height) {
  if (type === "terminator" || type === "onpage") {
    return section(0, `<Row T="Ellipse" IX="1"><Cell N="X" V="${num(width / 2)}" F="Width*0.5"/><Cell N="Y" V="${num(height / 2)}" F="Height*0.5"/><Cell N="A" V="${num(width)}" F="Width*1"/><Cell N="B" V="${num(height / 2)}" F="Height*0.5"/><Cell N="C" V="${num(width / 2)}" F="Width*0.5"/><Cell N="D" V="${num(height)}" F="Height*1"/></Row>`);
  }
  if (type === "decision") return section(0, relLoop([[0.5, 1], [1, 0.5], [0.5, 0], [0, 0.5], [0.5, 1]]));
  if (type === "data") return section(0, relLoop([[0.18, 1], [1, 1], [0.82, 0], [0, 0], [0.18, 1]]));
  if (type === "preparation") return section(0, relLoop([[0.2, 1], [0.8, 1], [1, 0.5], [0.8, 0], [0.2, 0], [0, 0.5], [0.2, 1]]));
  if (type === "manual") return section(0, relLoop([[0, 0.72], [1, 1], [1, 0], [0, 0], [0, 0.72]]));
  if (type === "offpage") return section(0, relLoop([[0, 1], [0.76, 1], [1, 0.5], [0.76, 0], [0, 0], [0, 1]]));
  if (type === "delay") {
    return section(0, [
      relPoint("RelMoveTo", 1, 0, 1),
      relPoint("RelLineTo", 2, 0.62, 1),
      `<Row T="RelQuadBezTo" IX="3"><Cell N="X" V="0.62"/><Cell N="Y" V="0"/><Cell N="A" V="1.05"/><Cell N="B" V="0.5"/></Row>`,
      relPoint("RelLineTo", 4, 0, 0),
      relPoint("RelLineTo", 5, 0, 1),
    ].join(""));
  }
  if (type === "document") {
    return section(0, [
      relPoint("RelMoveTo", 1, 0, 1),
      relPoint("RelLineTo", 2, 1, 1),
      relPoint("RelLineTo", 3, 1, 0.18),
      `<Row T="RelQuadBezTo" IX="4"><Cell N="X" V="0.5"/><Cell N="Y" V="0.04"/><Cell N="A" V="0.75"/><Cell N="B" V="0.32"/></Row>`,
      `<Row T="RelQuadBezTo" IX="5"><Cell N="X" V="0"/><Cell N="Y" V="0.18"/><Cell N="A" V="0.25"/><Cell N="B" V="-0.08"/></Row>`,
      relPoint("RelLineTo", 6, 0, 1),
    ].join(""));
  }
  if (type === "bus") {
    const y = height / 2;
    return section(1, `<Row T="MoveTo" IX="1"><Cell N="X" V="0"/><Cell N="Y" V="${num(y)}" F="Height*0.5"/></Row><Row T="LineTo" IX="2"><Cell N="X" V="${num(width)}" F="Width*1"/><Cell N="Y" V="${num(y)}" F="Height*0.5"/></Row>`);
  }
  if (type === "subprocess") {
    const inset = Math.min(width * 0.12, 0.18);
    const bar = (index, x) => `<Section N="Geometry" IX="${index}"><Cell N="NoFill" V="1"/><Cell N="NoLine" V="0"/><Row T="MoveTo" IX="1"><Cell N="X" V="${num(x)}"/><Cell N="Y" V="0"/></Row><Row T="LineTo" IX="2"><Cell N="X" V="${num(x)}"/><Cell N="Y" V="${num(height)}" F="Height*1"/></Row></Section>`;
    return section(0, relLoop([[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]])) + bar(1, inset) + bar(2, width - inset);
  }
  return section(0, relLoop([[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]]));
}

function polyline(points) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const point of points) {
    minX = Math.min(minX, point.x);
    minY = Math.min(minY, point.y);
    maxX = Math.max(maxX, point.x);
    maxY = Math.max(maxY, point.y);
  }
  if (maxX - minX < 0.02) {
    const mid = (minX + maxX) / 2;
    minX = mid - 0.01;
    maxX = mid + 0.01;
  }
  if (maxY - minY < 0.02) {
    const mid = (minY + maxY) / 2;
    minY = mid - 0.01;
    maxY = mid + 0.01;
  }
  const rows = points.map((point, index) => {
    const type = index ? "LineTo" : "MoveTo";
    return `<Row T="${type}" IX="${index + 1}"><Cell N="X" V="${num(point.x - minX)}"/><Cell N="Y" V="${num(point.y - minY)}"/></Row>`;
  }).join("");
  return {
    pinX: (minX + maxX) / 2,
    pinY: (minY + maxY) / 2,
    w: maxX - minX,
    h: maxY - minY,
    geometry: section(1, rows),
  };
}

function userSection(type) {
  if (!type) return "";
  return `<Section N="User"><Row N="MisioType"><Cell N="Value" V="${xml(type)}" U="STR"/><Cell N="Prompt" V=""/></Row></Section>`;
}

function shapeXml(id, shape, extra) {
  const arrows = shape.arrows || "";
  return `<Shape ID="${id}" Type="Shape" LineStyle="3" FillStyle="3" TextStyle="3">${[
    cell("PinX", shape.pinX),
    cell("PinY", shape.pinY),
    cell("Width", shape.w),
    cell("Height", shape.h),
    cell("LocPinX", shape.w / 2, "Width*0.5"),
    cell("LocPinY", shape.h / 2, "Height*0.5"),
    cell("Angle", 0),
    cell("FlipX", shape.flipX ? 1 : 0),
    cell("FlipY", shape.flipY ? 1 : 0),
    shape.beginX == null ? "" : cell("BeginX", shape.beginX),
    shape.beginY == null ? "" : cell("BeginY", shape.beginY),
    shape.endX == null ? "" : cell("EndX", shape.endX),
    shape.endY == null ? "" : cell("EndY", shape.endY),
    cell("FillForegnd", shape.fill || "#fffcf7"),
    cell("FillPattern", shape.noFill ? 0 : 1),
    cell("LineColor", shape.line || "#1c1915"),
    cell("LineWeight", shape.weight || 0.015625),
    cell("LinePattern", shape.dashed ? 2 : 1),
    cell("VerticalAlign", shape.valign || 1),
    shape.ink ? `<Section N="Character"><Row IX="0"><Cell N="Color" V="${xml(shape.ink)}"/></Row></Section>` : "",
    shape.hideText ? cell("HideText", 1) : "",
    arrows,
    userSection(shape.misioType),
    shape.geometry,
    extra || "",
    `<Text>${xml(shape.text || "")}</Text>`,
  ].join("")}</Shape>`;
}

function contentTypes(pageCount, hasPng) {
  const png = hasPng ? `<Default Extension="png" ContentType="image/png"/>` : "";
  const pages = [];
  for (let index = 1; index <= pageCount; index += 1) {
    pages.push(`  <Override PartName="/visio/pages/page${index}.xml" ContentType="application/vnd.ms-visio.page+xml"/>`);
  }
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  ${png}
  <Override PartName="/visio/document.xml" ContentType="application/vnd.ms-visio.drawing.main+xml"/>
  <Override PartName="/visio/pages/pages.xml" ContentType="application/vnd.ms-visio.pages+xml"/>
${pages.join("\n")}
  <Override PartName="/visio/windows.xml" ContentType="application/vnd.ms-visio.windows+xml"/>
  <Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>
  <Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>
</Types>`;
}

function documentXml(pageWidth, pageHeight, payload) {
  const embedded = payload ? `<SolutionXML Name="Misio">${cdata(payload)}</SolutionXML>` : "";
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<VisioDocument xmlns="${VISIO_NS}" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xml:space="preserve">
  <DocumentSettings TopPage="0" DefaultTextStyle="3" DefaultLineStyle="3" DefaultFillStyle="3" DefaultGuideStyle="4">
    <GlueSettings>9</GlueSettings>
    <SnapSettings>295</SnapSettings>
    <SnapExtensions>34</SnapExtensions>
    <DynamicGridEnabled>0</DynamicGridEnabled>
  </DocumentSettings>
  <FaceNames><FaceName NameU="Segoe UI" CharSets="1073742335 -65536" Flags="325"/></FaceNames>
  <StyleSheets>
    <StyleSheet ID="0" NameU="No Style" Name="No Style">
      <Cell N="EnableLineProps" V="1"/>
      <Cell N="EnableFillProps" V="1"/>
      <Cell N="EnableTextProps" V="1"/>
    </StyleSheet>
    <StyleSheet ID="3" NameU="Normal" Name="Normal" LineStyle="3" FillStyle="3" TextStyle="3">
      <Cell N="LineWeight" V="0.01041666666666667"/>
      <Cell N="LineColor" V="#1c1915"/>
      <Cell N="LinePattern" V="1"/>
      <Cell N="FillForegnd" V="#fffcf7"/>
      <Cell N="FillPattern" V="1"/>
      <Cell N="Font" V="0"/>
      <Cell N="Size" V="0.16666666666666666"/>
    </StyleSheet>
  </StyleSheets>
  ${embedded}
</VisioDocument>`;
}

function pagesXml(pages) {
  const body = pages.map((page, index) => `  <Page ID="${index}" NameU="${xml(page.name)}" Name="${xml(page.name)}">
    <PageSheet LineStyle="0" FillStyle="0" TextStyle="0">
      ${cell("PageWidth", page.width)}
      ${cell("PageHeight", page.height)}
      ${cell("PageScale", 1)}
      ${cell("DrawingScale", 1)}
      ${cell("DrawingResizeType", 1)}
    </PageSheet>
    <Rel r:id="rId${index + 1}"/>
  </Page>`).join("\n");
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Pages xmlns="${VISIO_NS}" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xml:space="preserve">
${body}
</Pages>`;
}

function pageXml(shapes, connects) {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<PageContents xmlns="${VISIO_NS}" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xml:space="preserve">
  <Shapes>${shapes.join("")}</Shapes>
  <Connects>${connects.join("")}</Connects>
</PageContents>`;
}

function rels(pairs) {
  const rows = pairs.map(([id, type, target]) => `<Relationship Id="${id}" Type="${type}" Target="${target}"/>`).join("");
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="${REL_NS}">${rows}</Relationships>`;
}

function buildPage(sheet, mediaFiles, nextImage) {
  const shapes = sheet.shapes || [];
  const connectors = (sheet.connectors || []).filter((connector) => connector.points && connector.points.length >= 2);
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
  for (const shape of shapes) {
    include(shape.x, shape.y);
    include(shape.x + shape.w, shape.y + shape.h);
  }
  for (const connector of connectors) {
    for (const point of connector.points) include(point.x, point.y);
  }
  if (!Number.isFinite(minX)) {
    minX = 0;
    minY = 0;
    maxX = 320;
    maxY = 180;
  }
  const margin = 0.5;
  const pageWidth = (maxX - minX) / PX_PER_INCH + margin * 2;
  const pageHeight = (maxY - minY) / PX_PER_INCH + margin * 2;
  const vx = (x) => (x - minX) / PX_PER_INCH + margin;
  const vy = (y) => pageHeight - ((y - minY) / PX_PER_INCH + margin);
  const images = sheet.images || {};
  const shapeXmls = [];
  const connectXml = [];
  const pageRels = [];
  let nextId = 1;
  const idOf = {};
  for (const shape of shapes) {
    const id = nextId;
    nextId += 1;
    idOf[String(shape.id)] = id;
    const pinX = vx(shape.x + shape.w / 2);
    const pinY = vy(shape.y + shape.h / 2);
    const width = Math.max(shape.w / PX_PER_INCH, 0.05);
    const height = Math.max(shape.h / PX_PER_INCH, 0.05);
    const png = images[shape.id] || images[String(shape.id)];
    let extra = "";
    let hideText = false;
    if (png) {
      const imageName = "image" + nextImage() + ".png";
      mediaFiles.push({ name: "visio/media/" + imageName, data: png });
      const rel = "rId" + (pageRels.length + 1);
      pageRels.push([
        rel,
        "http://schemas.openxmlformats.org/officeDocument/2006/relationships/image",
        "../media/" + imageName,
      ]);
      extra = `${cell("ImgOffsetX", 0)}${cell("ImgOffsetY", 0)}${cell("ImgWidth", width, "Width*1")}${cell("ImgHeight", height, "Height*1")}<ForeignData ForeignType="Bitmap" CompressionType="PNG"><Rel r:id="${rel}"/></ForeignData>`;
      hideText = !shape.image;
    }
    const kind = VECTOR_TYPES.has(shape.type) && !png ? shape.type : "process";
    shapeXmls.push(shapeXml(id, {
      pinX,
      pinY,
      w: width,
      h: height,
      text: shape.text || "",
      fill: shape.fill || "#fffcf7",
      line: shape.line || "#1c1915",
      ink: shape.ink || "",
      weight: Number(shape.weight) > 0 ? Number(shape.weight) / PX_PER_INCH : (shape.type === "bus" ? 0.03 : 0.015625),
      flipX: Boolean(shape.flipX),
      flipY: Boolean(shape.flipY),
      dashed: shape.type === "text" ? true : Boolean(shape.dashed),
      noFill: shape.type === "bus" || Boolean(shape.noFill),
      hideText,
      valign: shape.type === "lane" || shape.valign === "top" ? 0 : shape.valign === "bottom" ? 2 : 1,
      misioType: shape.type,
      geometry: png ? geometryFor("process", width, height) : geometryFor(kind, width, height),
    }, extra));
  }
  for (const connector of connectors) {
    const id = nextId;
    nextId += 1;
    const inches = connector.points.map((point) => ({ x: vx(point.x), y: vy(point.y) }));
    const line = polyline(inches);
    const ends = connector.ends === "both" ? "both" : connector.ends === "none" ? "none" : "end";
    const arrows = [
      cell("BeginArrow", ends === "both" ? 5 : 0),
      cell("EndArrow", ends === "none" ? 0 : 5),
      cell("BeginArrowSize", 1),
      cell("EndArrowSize", 1),
    ].join("");
    const last = inches[inches.length - 1];
    shapeXmls.push(shapeXml(id, {
      pinX: line.pinX,
      pinY: line.pinY,
      w: line.w,
      h: line.h,
      text: connector.text || "",
      fill: "#fffcf7",
      line: connector.color || "#1c1915",
      ink: connector.ink || "",
      noFill: true,
      dashed: Boolean(connector.dashed),
      weight: Number(connector.weight) > 0 ? Number(connector.weight) / PX_PER_INCH : 1.5 / PX_PER_INCH,
      geometry: line.geometry,
      arrows,
      misioType: "",
      beginX: inches[0].x,
      beginY: inches[0].y,
      endX: last.x,
      endY: last.y,
    }));
    const fromId = idOf[String(connector.fromId)];
    const toId = idOf[String(connector.toId)];
    if (fromId && toId) {
      connectXml.push(`<Connect FromSheet="${id}" FromCell="BeginX" ToSheet="${fromId}" ToCell="PinX"/>`);
      connectXml.push(`<Connect FromSheet="${id}" FromCell="EndX" ToSheet="${toId}" ToCell="PinX"/>`);
    }
  }
  return {
    name: sheet.name || "Page-1",
    width: pageWidth,
    height: pageHeight,
    xml: pageXml(shapeXmls, connectXml),
    rels: pageRels,
  };
}

function write(model, options) {
  const embed = !options || options.embed !== false;
  const sheets = Array.isArray(model.sheets) && model.sheets.length
    ? model.sheets
    : [{ name: "Page-1", shapes: model.shapes || [], connectors: model.connectors || [], images: model.images || {} }];
  const mediaFiles = [];
  let imageCount = 0;
  const built = sheets.map((sheet) => buildPage(sheet, mediaFiles, () => {
    imageCount += 1;
    return imageCount;
  }));
  const pageRels = built.map((page, index) => [
    "rId" + (index + 1),
    "http://schemas.microsoft.com/visio/2010/relationships/page",
    "page" + (index + 1) + ".xml",
  ]);
  const files = [
    { name: "[Content_Types].xml", data: contentTypes(built.length, mediaFiles.length > 0) },
    { name: "_rels/.rels", data: rels([
      ["rId1", "http://schemas.microsoft.com/visio/2010/relationships/document", "visio/document.xml"],
      ["rId2", "http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties", "docProps/core.xml"],
      ["rId3", "http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties", "docProps/app.xml"],
    ]) },
    { name: "docProps/core.xml", data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>Misio</dc:title><dc:creator>Misio</dc:creator></cp:coreProperties>` },
    { name: "docProps/app.xml", data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>Misio</Application></Properties>` },
    { name: "visio/document.xml", data: documentXml(built[0].width, built[0].height, embed ? model.json || "" : "") },
    { name: "visio/_rels/document.xml.rels", data: rels([
      ["rId1", "http://schemas.microsoft.com/visio/2010/relationships/pages", "pages/pages.xml"],
      ["rId2", "http://schemas.microsoft.com/visio/2010/relationships/windows", "windows.xml"],
    ]) },
    { name: "visio/pages/pages.xml", data: pagesXml(built) },
    { name: "visio/pages/_rels/pages.xml.rels", data: rels(pageRels) },
    { name: "visio/windows.xml", data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Windows xmlns="${VISIO_NS}" ClientWidth="1600" ClientHeight="900"><Window ID="0" WindowType="Drawing" WindowState="1073741824"><Page ID="0"/></Window></Windows>` },
  ];
  built.forEach((page, index) => {
    files.push({ name: "visio/pages/page" + (index + 1) + ".xml", data: page.xml });
    if (page.rels.length) {
      files.push({ name: "visio/pages/_rels/page" + (index + 1) + ".xml.rels", data: rels(page.rels) });
    }
  });
  for (const media of mediaFiles) files.push(media);
  return zipSync(files.map((file) => ({
    name: file.name,
    data: file.data instanceof Uint8Array ? file.data : new TextEncoder().encode(file.data),
    method: 0,
  })));
}

window.MisioVisio = {
  read,
  write,
  unzip,
  zip,
};
