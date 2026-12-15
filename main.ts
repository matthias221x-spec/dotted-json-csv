import { readdirSync, readFileSync, openSync, writeSync, closeSync } from "node:fs";

// Flatten a JSON array of objects into a CSV table with dotted column
// names, sorted in JavaScript's default string order. Least CPU wins,
// so the hot path avoids per-row objects: each row is stored as a flat
// [columnId, field, columnId, field, ...] array, column ids are
// remapped to sorted positions once, and each output row is scattered
// into a reused array that join() renders with empty holes as empty
// cells.

const inDir = process.env.MAKEFUN_INPUT_DIR || "/input";
const outDir = process.env.MAKEFUN_OUTPUT_DIR || "/output";
const inName = readdirSync(inDir)[0];
const rows = JSON.parse(readFileSync(inDir + "/" + inName, "utf8"));

const NEEDS_QUOTE = /[,"\n\r]/;

// The final CSV field text for one cell value, quoted only when it
// holds a comma, a double quote, a line feed or a carriage return.
function fieldOf(value) {
  let text;
  if (value === null) return "";
  const kind = typeof value;
  if (kind === "string") text = value;
  else if (kind === "object") text = JSON.stringify(value); // an array
  else return "" + value; // number or boolean: never needs quoting
  if (NEEDS_QUOTE.test(text)) return '"' + text.replace(/"/g, '""') + '"';
  return text;
}

const columnId = Object.create(null);
const columns = [];
const flatRows = [];

function flatten(obj, prefix, out) {
  for (const key in obj) {
    const value = obj[key];
    if (value !== null && typeof value === "object" && !Array.isArray(value)) {
      flatten(value, prefix + key + ".", out);
    } else {
      const name = prefix + key;
      let id = columnId[name];
      if (id === undefined) {
        id = columns.length;
        columnId[name] = id;
        columns.push(name);
      }
      out.push(id, fieldOf(value));
    }
  }
}

for (let r = 0; r < rows.length; r++) {
  const flat = [];
  flatten(rows[r], "", flat);
  flatRows.push(flat);
}

const sorted = columns.slice().sort();
const position = new Int32Array(columns.length);
for (let p = 0; p < sorted.length; p++) position[columnId[sorted[p]]] = p;

// Write in ~64 KiB pieces: on the practice example this beats
// joining the whole table into one string and writing it at once.
const outName = inName.endsWith(".in") ? inName.slice(0, -3) + ".out" : inName + ".out";
const fd = openSync(outDir + "/" + outName, "w");
let chunk = sorted.map(fieldOf).join(",") + "\n";

const cells = new Array(sorted.length);
for (let r = 0; r < flatRows.length; r++) {
  const flat = flatRows[r];
  for (let i = 0; i < flat.length; i += 2) cells[position[flat[i]]] = flat[i + 1];
  chunk += cells.join(",") + "\n";
  if (chunk.length > 65536) {
    writeSync(fd, chunk);
    chunk = "";
  }
  for (let i = 0; i < flat.length; i += 2) cells[position[flat[i]]] = undefined;
}
if (chunk) writeSync(fd, chunk);
closeSync(fd);
