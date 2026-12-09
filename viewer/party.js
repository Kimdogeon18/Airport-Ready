import { hasSeatTrait, hasSeatRestriction } from "./seatTraits.js";

const PARTY_PATTERNS = {
  1: [[[1], "한 자리"]],
  2: [[[2], "둘이 나란히"], [[1, 1], "한 명씩"]],
  3: [[[3], "셋이 나란히"], [[2, 1], "두 명 + 한 명"], [[1, 1, 1], "한 명씩"]],
  4: [[[4], "넷이 나란히"], [[3, 1], "세 명 + 한 명"], [[2, 2], "두 명씩"],
      [[2, 1, 1], "한 쌍 + 한 명씩"], [[1, 1, 1, 1], "한 명씩"]],
};

export function partyRowKey([row, , , deck = 1]) {
  return `${deck}:${row}`;
}

export function partyBlocks(layout, cabinClass, maxSize, includeDesignated = false) {
  const blocks = Array.from({ length: maxSize + 1 }, () => []);
  for (const row of layout.rows) {
    const [number, cls, groups, deck = 1] = row;
    if (cls !== cabinClass) continue;
    const location = { joinKey: partyRowKey(row), deck };
    groups.forEach((letters, group) => {
      for (let start = 0; start < letters.length; start++) {
        const ids = [];
        for (let end = start; end < letters.length && ids.length < maxSize; end++) {
          const id = number + letters[end];
          // A gap or a seat with an unverified restriction ends this block.
          const restrictions = layout.seats[id]?.[2];
          if (letters[end] === "." || restrictions == null || (restrictions & (includeDesignated ? 4 : 15))) break;
          ids.push(id);
          blocks[ids.length].push({ row: location, group, start, end, ids: [...ids] });
        }
      }
    });
  }
  return blocks;
}

export function partyMatch(blocks, pattern, { sameRow = false, sameDeck = true, exampleOnly = false } = {}) {
  const sizes = [...new Set(pattern)];
  const eligible = new Set();
  let example = null;
  const byLocation = new Map();
  const locationKey = block => sameRow ? block.row.joinKey : sameDeck ? block.row.deck : 0;
  const assigned = blocks[pattern[0]][0]?.mask != null;
  const peopleCount = pattern.reduce((sum, size) => sum + size, 0);
  const fullMask = (1 << peopleCount) - 1;
  for (const size of sizes) for (const block of blocks[size]) {
    const key = locationKey(block);
    if (!byLocation.has(key)) {
      byLocation.set(key, {
        blocks: Array.from({ length: blocks.length }, () => []),
        byPerson: Array.from({ length: assigned ? peopleCount : 0 }, () =>
          Array.from({ length: blocks.length }, () => [])),
      });
    }
    const pool = byLocation.get(key);
    pool.blocks[size].push(block);
    if (assigned) for (const person of block.people) pool.byPerson[person][size].push(block);
  }
  function compatible(a, b) {
    // Distinct groups on one row may cross an aisle. Blocks in the same
    // group must have an unselected position between them.
    return a.row.joinKey !== b.row.joinKey || a.group !== b.group ||
      a.end + 1 < b.start || b.end + 1 < a.start;
  }
  function complete(selected, remaining, pool, used) {
    if (!remaining.length) return selected;
    const availableSizes = [...new Set(remaining)];
    let candidates = pool.blocks;
    if (assigned) {
      let fewest = Infinity;
      for (let mask = fullMask & ~used; mask; mask &= mask - 1) {
        const person = Math.log2(mask & -mask);
        const choices = pool.byPerson[person];
        const count = availableSizes.reduce((sum, size) => sum + choices[size].length, 0);
        if (count === 0) return null;
        if (count < fewest) {
          candidates = choices;
          fewest = count;
        }
      }
    }
    for (const size of assigned ? availableSizes : [remaining[0]]) {
      const rest = [...remaining];
      rest.splice(rest.indexOf(size), 1);
      for (const block of candidates[size]) {
        if ((block.mask & used) || !selected.every(other => compatible(block, other))) continue;
        const result = complete([...selected, block], rest, pool, used | (block.mask ?? 0));
        if (result) return result;
      }
    }
    return null;
  }
  for (const size of sizes) {
    const remaining = [...pattern];
    remaining.splice(remaining.indexOf(size), 1);
    for (const block of blocks[size]) {
      if (block.ids.every(id => eligible.has(id)) && example) continue;
      const pool = byLocation.get(locationKey(block));
      if (remaining.some(size => !pool.blocks[size].length)) continue;
      const result = complete([block], remaining, pool, block.mask ?? 0);
      if (!result) continue;
      example ??= result;
      for (const match of result) for (const id of match.ids) eligible.add(id);
      if (exampleOnly) return { example, eligible };
    }
  }
  return example ? { example, eligible } : null;
}

export function partyOptions(layout, cabinClass, size, sameDeck = true) {
  const blocks = partyBlocks(layout, cabinClass, size);
  return PARTY_PATTERNS[size].flatMap(([pattern, label]) => {
    const match = partyMatch(blocks, pattern, { sameDeck });
    return match ? [{ key: pattern.join("+"), label, pattern, match, blocks }] : [];
  });
}

export const PARTY_PREFERENCES = {
  window: ["창가석", seat => hasSeatTrait(seat, "window")],
  aisle: ["통로석", seat => hasSeatTrait(seat, "aisle")],
  // 이코노미가 쓰는 화장실까지 열 거리(seat[5], 0.5 = 바로 앞뒤 열)가 4.5 이하 = 화장실 앞뒤 4~5열 안쪽
  nearLavatory: ["화장실 가까이 (앞뒤 4~5열 안쪽)", seat => seat?.[5] != null && seat[5] <= 4.5],
  legroom: ["엑스트라 레그룸 표시", seat => hasSeatTrait(seat, "extra_legroom")],
  bassinet: ["요람 앞 좌석", seat => hasSeatTrait(seat, "bassinet")],
  pet: ["반려동물 지정 좌석", seat => hasSeatRestriction(seat, "pet_designated")],
  exitRow: ["비상구열 (이용 조건을 확인한 승객만 선택)", seat => hasSeatTrait(seat, "exit_row")],
  front: ["프론트 존", seat => hasSeatTrait(seat, "front_preferred")],
  accessible: ["장애인 지정 좌석", seat => hasSeatRestriction(seat, "disabled_designated")],
  bulkhead: ["벽 바로 뒤 좌석", seat => hasSeatTrait(seat, "bulkhead")],
};

export const FIXED_PARTY_PREFERENCES = new Set(["bassinet", "pet", "exitRow", "accessible"]);

export function partySeatMatches(seat, key) {
  return Boolean(PARTY_PREFERENCES[key][1](seat));
}

export function passengerBlocks(layout, blocks, pattern, passengers) {
  const peopleBySeat = new Map();
  for (const { ids: [id] } of blocks[1]) {
    const seat = layout.seats[id];
    peopleBySeat.set(id, passengers.flatMap((keys, person) => {
      const allowed = (keys.includes("pet") ? 1 : 0) | (keys.includes("accessible") ? 2 : 0) |
        (keys.includes("exitRow") ? 8 : 0);
      const fits = !(seat[2] & ~allowed) && keys.every(key => partySeatMatches(seat, key));
      return fits ? [person] : [];
    }));
  }

  const seatedPeople = new Set([...peopleBySeat.values()].flat());
  if (seatedPeople.size < passengers.length) return null;
  // Check if every passenger can get a distinct seat, even before applying the seating pattern.
  const masks = new Set([0]);
  const fullMask = (1 << passengers.length) - 1;
  for (const people of peopleBySeat.values()) {
    for (const used of [...masks]) for (const person of people) {
      if (!(used & (1 << person))) masks.add(used | (1 << person));
    }
    if (masks.has(fullMask)) break;
  }
  if (!masks.has(fullMask)) return null;

  const usedSizes = new Set(pattern);
  const pools = blocks.map((pool, size) => {
    if (!usedSizes.has(size)) return [];
    return pool.flatMap(block => {
      // One assignment per set of passengers is enough for the same block of seats.
      const variants = new Map();
      function assign(people, mask) {
        if (people.length === block.ids.length) {
          if (!variants.has(mask)) variants.set(mask, { ...block, people, mask });
          return;
        }
        for (const person of peopleBySeat.get(block.ids[people.length])) {
          if (!(mask & (1 << person))) assign([...people, person], mask | (1 << person));
        }
      }
      assign([], 0);
      return [...variants.values()];
    });
  });
  if (pattern.some(size => !pools[size].length)) return null;
  return pools;
}

export function matchPartyPassengers(layout, blocks, pattern, passengers, location, exampleOnly = false) {
  const pools = passengerBlocks(layout, blocks, pattern, passengers);
  return pools ? partyMatch(pools, pattern, { ...location, exampleOnly }) : null;
}

export function recommendParty(layout, blocks, pattern, priorities, passengers, location) {
  function find(requested, exampleOnly = false) {
    return matchPartyPassengers(layout, blocks, pattern, requested, location, exampleOnly);
  }

  const full = find(passengers);
  if (full) return { result: full, alternatives: [] };

  let alternatives = [passengers.map(keys => keys.filter(key => FIXED_PARTY_PREFERENCES.has(key)))];
  if (!find(alternatives[0], true)) return { result: null, alternatives: [] };

  for (const key of priorities) {
    if (FIXED_PARTY_PREFERENCES.has(key)) continue;
    const recipients = passengers.flatMap((keys, person) => keys.includes(key) ? [person] : []);
    // Keep every feasible recipient choice at the highest possible count.
    // A lower-priority condition can then break ties between those choices.
    const byCount = Array.from({ length: recipients.length + 1 }, () => []);
    for (let mask = 1; mask < (1 << recipients.length); mask++) {
      const chosen = recipients.filter((_, i) => mask & (1 << i));
      byCount[chosen.length].push(chosen);
    }
    for (let count = recipients.length; count >= 1; count--) {
      const viable = alternatives.flatMap(requested => byCount[count].flatMap(chosen => {
        const next = requested.map((keys, person) => chosen.includes(person) ? [...keys, key] : keys);
        return find(next, true) ? [next] : [];
      }));
      if (viable.length) {
        alternatives = viable;
        break;
      }
    }
  }

  return { result: null, alternatives };
}
