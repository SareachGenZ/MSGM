import { createHash, randomBytes } from "node:crypto";
export const digest = (text: string) => createHash("sha256").update(text).digest("hex");
export const newReference = () => randomBytes(32).toString("base64url");

// Fixed QR version 3-L, byte mode, one Reed-Solomon block.
// Return binary rows only. Render with a four-module white quiet zone.
export function qrRows(reference: string) {
  if (!/^[a-zA-Z0-9_-]{43}$/.test(reference)) throw new Error("Invalid reference length");
  const bits =
    "0100" +
    "00101011" +
    Array.from(Buffer.from(reference), (n) => n.toString(2).padStart(8, "0")).join("") +
    "0000";
  const data = Array.from({ length: 55 }, (_, i) =>
    i < 45 ? parseInt(bits.slice(i * 8, i * 8 + 8), 2) : i % 2 ? 236 : 17,
  );
  function multiply(a: number, b: number) {
    let result = 0;
    while (b) {
      if (b & 1) result ^= a;
      b >>= 1;
      a = (a << 1) ^ (a & 128 ? 0x11d : 0);
    }
    return result;
  }
  const parity = Array<number>(15).fill(0);
  const generator = [29, 196, 111, 163, 112, 74, 10, 105, 105, 139, 132, 151, 32, 134, 26];
  for (const byte of data) {
    const factor = byte ^ (parity.shift() ?? 0);
    parity.push(0);
    generator.forEach((v, i) => {
      parity[i] = (parity[i] ?? 0) ^ multiply(factor, v);
    });
  }
  const codewords = [...data, ...parity];
  const grid = Array.from({ length: 29 }, () => Array<number>(29).fill(-1));
  function set(x: number, y: number, dark: boolean) {
    const row = grid[y];
    if (row && x >= 0 && x < 29) row[x] = Number(dark);
  }
  for (let i = 0; i < 29; i++) {
    set(6, i, i % 2 === 0);
    set(i, 6, i % 2 === 0);
  }
  function square(cx: number, cy: number, size: number) {
    for (let y = -size; y <= size; y++)
      for (let x = -size; x <= size; x++) {
        const d = Math.max(Math.abs(x), Math.abs(y));
        set(cx + x, cy + y, size === 4 ? d !== 2 && d !== 4 : d !== 1);
      }
  }
  square(3, 3, 4);
  square(25, 3, 4);
  square(3, 25, 4);
  square(22, 22, 2);
  const masks = [
    (x: number, y: number) => (x + y) % 2,
    (_x: number, y: number) => y % 2,
    (x: number) => x % 3,
    (x: number, y: number) => (x + y) % 3,
    (x: number, y: number) => (Math.floor(y / 2) + Math.floor(x / 3)) % 2,
    (x: number, y: number) => ((x * y) % 2) + ((x * y) % 3),
    (x: number, y: number) => (((x * y) % 2) + ((x * y) % 3)) % 2,
    (x: number, y: number) => (((x + y) % 2) + ((x * y) % 3)) % 2,
  ];
  const base = grid.map((row) => row.slice());
  let best: string[] = [],
    lowest = Infinity;
  for (const [mask, apply] of masks.entries()) {
    base.forEach((row, i) => {
      grid[i] = row.slice();
    });
    const format = [0x77c4, 0x72f3, 0x7daa, 0x789d, 0x662f, 0x6318, 0x6c41, 0x6976][mask] ?? 0;
    for (let i = 0; i < 15; i++) {
      const bit = !!(format & (1 << i));
      if (i < 8) set(8, i < 6 ? i : i + 1, bit);
      else set(i === 8 ? 7 : 14 - i, 8, bit);
      if (i < 8) set(28 - i, 8, bit);
      else set(8, 14 + i, bit);
    }
    set(8, 21, true);
    let index = 0,
      up = true;
    for (let right = 28; right > 0; right -= 2) {
      if (right === 6) right--;
      for (let i = 0; i < 29; i++) {
        const y = up ? 28 - i : i;
        for (const x of [right, right - 1]) {
          if (grid[y]?.[x] !== -1) continue;
          const bit = ((codewords[index >> 3] ?? 0) >> (7 - (index % 8))) & 1;
          set(x, y, Boolean(bit) !== (apply(x, y) === 0));
          index++;
        }
      }
      up = !up;
    }
    const rows = grid.map((row) => row.join(""));
    let penalty = 0;
    for (const line of [...rows, ...rows.map((_, x) => rows.map((row) => row[x]).join(""))]) {
      for (const run of line.match(/0{5,}|1{5,}/g) ?? []) penalty += run.length - 2;
      penalty += 40 * (("0000" + line + "0000").match(/(?=10111010000|00001011101)/g)?.length ?? 0);
    }
    for (let y = 1; y < 29; y++)
      for (let x = 1; x < 29; x++) {
        const a = rows[y]?.[x];
        if (a === rows[y]?.[x - 1] && a === rows[y - 1]?.[x] && a === rows[y - 1]?.[x - 1])
          penalty += 3;
      }
    penalty +=
      10 * Math.floor((Math.abs(rows.join("").split("1").length - 1 - 841 / 2) * 20) / 841);
    if (penalty < lowest) {
      lowest = penalty;
      best = rows;
    }
  }
  return best;
}
