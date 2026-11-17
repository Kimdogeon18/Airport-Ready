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

function partyBlocks(layout, cabinClass, maxSize, includeDesignated = false) {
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
          const restrictions = layout.seats[id]?.[2];
          if (letters[end] === "." || restrictions == null || (restrictions & (includeDesignated ? 4 : 15))) break;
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

// Rank each criterion using only the seats of passengers who requested it.
const PARTY_PREFERENCES = {
  window: ["창가석", seat => Number(Boolean(seat[1] & 1))],
  aisle: ["통로석", seat => Number(Boolean(seat[1] & 2))],
  legroom: ["엑스트라 레그룸 표시", seat => Number(Boolean(seat[1] & 8))],
  exit: ["예상 하차 문에 가까움 (1.5열 이내)", seat => seat[6] == null ? null : -seat[6]],
  bassinet: ["요람 앞 좌석", seat => Number(Boolean(seat[1] & 64))],
  pet: ["반려동물 지정 좌석", seat => Number(Boolean(seat[2] & 1))],
  exitRow: ["비상구열 (이용 조건을 확인한 승객만 선택)", seat => Number(Boolean(seat[1] & 32))],
  front: ["프론트 존", seat => Number(Boolean(seat[1] & 16))],
  accessible: ["장애인 지정 좌석", seat => Number(Boolean(seat[2] & 2))],
  bulkhead: ["벽 바로 뒤 좌석", seat => Number(Boolean(seat[1] & 256))],
};

// Match the viewer's existing proximity scale: 80+ is close.
// Criteria without a minimum can rank seats but cannot exclude them.
const PARTY_MINIMUM = { window: 1, aisle: 1, legroom: 1, exit: -1.5,
  bassinet: 1, pet: 1, exitRow: 1, front: 1, accessible: 1, bulkhead: 1 };

function partySeatMatches(seat, key) {
  const value = PARTY_PREFERENCES[key][1](seat);
  return value != null && value >= (PARTY_MINIMUM[key] ?? -Infinity);
}

function rankParty(layout, blocks, pattern, sameRow, priorities, passengers) {
  const zero = priorities.flatMap(() => [0, 0]);
  const add = (a, b) => a.map((v, i) => v + b[i]);
  const compare = (a, b) => {
    const i = a.findIndex((v, j) => v !== b[j]);
    return i < 0 ? 0 : a[i] - b[i];
  };
  const seats = new Map();
  for (const block of blocks[1]) {
    const id = block.ids[0];
    const seat = layout.seats[id];
    seats.set(id, passengers.flatMap((keys, person) => {
      const allowed = (keys.includes("pet") ? 1 : 0) | (keys.includes("accessible") ? 2 : 0) |
        (keys.includes("exitRow") ? 8 : 0);
      if ((seat[2] & ~allowed) || !keys.every(key => !(key in PARTY_MINIMUM) || partySeatMatches(seat, key))) return [];
      const value = priorities.flatMap(key => {
        const measured = keys.includes(key) ? PARTY_PREFERENCES[key][1](seat) : null;
        return measured == null ? [0, 0] : [1, measured];
      });
      return [{ person, value }];
    }));
  }
  if (passengers.some((_, person) => ![...seats.values()].some(list => list.some(x => x.person === person)))) return null;
  const pools = blocks.map(pool => pool.flatMap(block => {
    // Keep the best assignment for each set of passengers in this block.
    const variants = new Map();
    function assign(people, mask, value) {
      if (people.length === block.ids.length) {
        if (!variants.has(mask) || compare(value, variants.get(mask).value) > 0) {
          variants.set(mask, { ...block, people, mask, value });
        }
        return;
      }
      for (const { person, value: seatValue } of seats.get(block.ids[people.length])) {
        if (!(mask & (1 << person))) assign([...people, person], mask | (1 << person), add(value, seatValue));
      }
    }
    assign([], 0, zero);
    return [...variants.values()];
  }).sort((a, b) => compare(b.value, a.value)));
  if (pattern.some(size => !pools[size].length)) return null;
  function search(sizes, fixed = [], target = null) {
    const upper = [zero];
    for (let i = sizes.length - 1; i >= 0; i--) {
      upper.unshift(add(pools[sizes[i]][0].value, upper[0]));
    }
    let best = null;
    function visit(depth, selected, value, used) {
      const bound = add(value, upper[depth]);
      if (target && compare(bound, target) < 0) return;
      if (best && compare(bound, best.value) <= 0) return;
      if (depth === sizes.length) {
        best = { example: selected, value };
        return;
      }
      for (const block of pools[sizes[depth]]) {
        const nextValue = add(value, block.value);
        const nextBound = add(nextValue, upper[depth + 1]);
        if ((target && compare(nextBound, target) < 0) ||
            (best && compare(nextBound, best.value) <= 0)) break;
        if (block.mask & used) continue;
        if (sameRow && selected.length && block.row.joinKey !== selected[0].row.joinKey) continue;
        if (selected.some(other => other.row.joinKey === block.row.joinKey && other.group === block.group &&
            other.end + 1 >= block.start && block.end + 1 >= other.start)) continue;
        visit(depth + 1, [...selected, block], nextValue, used | block.mask);
        if (target && best) return;
      }
    }
    visit(0, fixed, fixed.reduce((sum, block) => add(sum, block.value), zero), fixed[0]?.mask ?? 0);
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
