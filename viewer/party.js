const PARTY_PATTERNS = {
  1: [[[1], "한 자리"]],
  2: [[[2], "둘이 나란히"], [[1, 1], "한 명씩"]],
  3: [[[3], "셋이 나란히"], [[2, 1], "두 명 + 한 명"], [[1, 1, 1], "한 명씩"]],
  4: [[[4], "넷이 나란히"], [[3, 1], "세 명 + 한 명"], [[2, 2], "두 명씩"],
      [[2, 1, 1], "한 쌍 + 한 명씩"], [[1, 1, 1, 1], "한 명씩"]],
};

function partyRowKey([row, , , deck = 1]) {
  return `${deck}:${row}`;
}

function partyBlocks(layout, cabinClass, maxSize) {
  const blocks = Array.from({ length: maxSize + 1 }, () => []);
  for (const row of layout.rows) {
    const [number, cls, groups] = row;
    if (cls !== cabinClass) continue;
    groups.forEach((letters, group) => {
      for (let start = 0; start < letters.length; start++) {
        const ids = [];
        for (let end = start; end < letters.length && ids.length < maxSize; end++) {
          const id = number + letters[end];
          // A gap or a seat with an unverified restriction ends this block.
          if (letters[end] === "." || layout.seats[id]?.[2] !== 0) break;
          ids.push(id);
          blocks[ids.length].push({ row: { joinKey: partyRowKey(row) }, group, start, end, ids: [...ids] });
        }
      }
    });
  }
  return blocks;
}

function partyMatch(blocks, pattern, sameRow = false) {
  const sizes = [...new Set(pattern)];
  const eligible = new Set();
  let example = null;
  const byRow = new Map();
  if (sameRow) {
    for (const size of sizes) for (const block of blocks[size]) {
      const key = block.row.joinKey;
      if (!byRow.has(key)) byRow.set(key, Array.from({ length: blocks.length }, () => []));
      byRow.get(key)[size].push(block);
    }
  }
  function compatible(a, b) {
    // Distinct groups on one row may cross an aisle. Blocks in the same
    // group must have an unselected position between them.
    return a.row.joinKey !== b.row.joinKey || a.group !== b.group ||
      a.end + 1 < b.start || b.end + 1 < a.start;
  }
  function complete(selected, remaining, pool) {
    if (!remaining.length) return selected;
    const [size, ...rest] = remaining;
    for (const block of pool[size]) {
      if (!selected.every(other => compatible(block, other))) continue;
      const result = complete([...selected, block], rest, pool);
      if (result) return result;
    }
    return null;
  }
  for (const size of sizes) {
    const remaining = [...pattern];
    remaining.splice(remaining.indexOf(size), 1);
    for (const block of blocks[size]) {
      if (block.ids.every(id => eligible.has(id)) && example) continue;
      const pool = sameRow ? byRow.get(block.row.joinKey) : blocks;
      const result = complete([block], remaining, pool);
      if (!result) continue;
      example ??= result;
      for (const match of result) for (const id of match.ids) eligible.add(id);
    }
  }
  return example ? { example, eligible } : null;
}

function partyOptions(layout, cabinClass, size) {
  const blocks = partyBlocks(layout, cabinClass, size);
  return PARTY_PATTERNS[size].flatMap(([pattern, label]) => {
    const match = partyMatch(blocks, pattern);
    return match ? [{ key: pattern.join("+"), label, pattern, match, blocks }] : [];
  });
}

// Each criterion compares confirmed seats first, then the sum of their
// measured values. Every candidate seats the same number of passengers.
const PARTY_PREFERENCES = {
  window: ["창가석", seat => Number(Boolean(seat[1] & 1))],
  aisle: ["통로석", seat => Number(Boolean(seat[1] & 2))],
  legroom: ["엑스트라 레그룸 표시", seat => Number(Boolean(seat[1] & 8))],
  exit: ["예상 하차 문에 가까움 (1.5열 이내)", seat => seat[6] == null ? null : -seat[6]],
  lavNear: ["화장실에 가까움 (1.5열 이내)", seat => seat[1] & 512 || seat[5] == null ? null : -seat[5]],
  lavFar: ["화장실에서 멂 (5.5열 이상)", seat => seat[1] & 512 ? null : seat[5]],
};

// Match the viewer's existing proximity scale: 80+ is close, 0 is far.
const PARTY_MINIMUM = { window: 1, aisle: 1, legroom: 1, exit: -1.5, lavNear: -1.5, lavFar: 5.5 };

function partyBlocksForPreferences(layout, blocks, preferences) {
  return blocks.map(pool => pool.filter(block => block.ids.every(id =>
    preferences.every(key => {
      const value = PARTY_PREFERENCES[key][1](layout.seats[id]);
      return value != null && value >= PARTY_MINIMUM[key];
    }))));
}

function rankParty(layout, blocks, pattern, sameRow, priorities) {
  const zero = priorities.flatMap(() => [0, 0]);
  const add = (a, b) => a.map((v, i) => v + b[i]);
  const compare = (a, b) => {
    const i = a.findIndex((v, j) => v !== b[j]);
    return i < 0 ? 0 : a[i] - b[i];
  };
  const pools = blocks.map(pool => pool.map(block => ({
    ...block,
    value: priorities.flatMap(key => {
      const read = PARTY_PREFERENCES[key][1];
      const values = block.ids.map(id => read(layout.seats[id])).filter(value => value != null);
      return [values.length, values.reduce((sum, value) => sum + value, 0)];
    }),
  })).sort((a, b) => compare(b.value, a.value)));
  if (pattern.some(size => !pools[size].length)) return null;
  function search(sizes, fixed = [], target = null) {
    const upper = [zero];
    for (let i = sizes.length - 1; i >= 0; i--) {
      upper.unshift(add(pools[sizes[i]][0].value, upper[0]));
    }
    let best = null;
    function visit(depth, selected, value) {
      const bound = add(value, upper[depth]);
      if (target && compare(bound, target) < 0) return;
      if (best && compare(bound, best.value) <= 0) return;
      if (depth === sizes.length) {
        best = { example: selected, value };
        return;
      }
      for (const block of pools[sizes[depth]]) {
        if (sameRow && selected.length && block.row.joinKey !== selected[0].row.joinKey) continue;
        if (selected.some(other => other.row.joinKey === block.row.joinKey && other.group === block.group &&
            other.end + 1 >= block.start && block.end + 1 >= other.start)) continue;
        visit(depth + 1, [...selected, block], add(value, block.value));
        if (target && best) return;
      }
    }
    visit(0, fixed, fixed.reduce((sum, block) => add(sum, block.value), zero));
    return best;
  }
  const best = search(pattern);
  if (!best) return null;
  const eligible = new Set(best.example.flatMap(block => block.ids));
  // Check whether each block can participate in a tied best combination.
  for (const size of new Set(pattern)) {
    const remaining = [...pattern];
    remaining.splice(remaining.indexOf(size), 1);
    for (const block of pools[size]) {
      if (block.ids.every(id => eligible.has(id))) continue;
      const tie = search(remaining, [block], best.value);
      if (tie) for (const item of tie.example) for (const id of item.ids) eligible.add(id);
    }
  }
  return { example: best.example, eligible };
}
