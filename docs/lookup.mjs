const abbreviations = {
  STREET: 'ST', AVENUE: 'AVE', PLACE: 'PL', BOULEVARD: 'BLVD', ROAD: 'RD',
  DRIVE: 'DR', COURT: 'CT', LANE: 'LN', PARKWAY: 'PKWY', HIGHWAY: 'HWY',
  TERRACE: 'TER', NORTH: 'N', SOUTH: 'S', EAST: 'E', WEST: 'W',
  NORTHEAST: 'NE', NORTHWEST: 'NW', SOUTHEAST: 'SE', SOUTHWEST: 'SW',
  WASHINGTON: 'WA', AV: 'AVE', WY: 'WAY', CIRCLE: 'CIR', ALLEY: 'ALY',
  TERR: 'TER', PKY: 'PKWY', BLV: 'BLVD', PLAZA: 'PLZ', CREST: 'CRST', CRESCENT: 'CRES',
};

export function normalize(text) {
  return text.toUpperCase().replace(/\./g, '').replace(/,/g, ' ')
    .replace(/\b(APT|UNIT|SUITE|STE|APARTMENT)\b\s*#?\s*[\w-]+|#\s*[\w-]+/g, '')
    .trim().replace(/\s+/g, ' ').replace(/ (USA?|UNITED STATES(?: OF AMERICA)?)$/, '')
    .replace(/(\d{5})-\d{4}$/, '$1')
    .replace(/\b(?:M L KING|MLK)(?: JR)?\b/g, 'MARTIN LUTHER KING JR')
    .replace(/\b[A-Z]+\b/g, word => abbreviations[word] ?? word)
    .replace(/\b([NS]) ([EW])\b/g, '$1$2');
}

export function houseNumber(input) {
  const match = input.match(/^\s*(\d{1,6})(?=$|\s|[a-z])/i);
  return match ? Number(match[1]) : null;
}

// See shard() in scripts/index.rs. All one- and two-digit numbers share
// one file. Longer numbers use groups based on the first three or four digits.
export function addressShard(number) {
  if (number < 100) return 0;
  const digits = String(number);
  const group = digits.length === 3 ? 0 : 1 + Number(digits[3]) % 5;
  return 1 + Number(digits.slice(0, 3)) % 43 + group * 43;
}

// A prime bucket count spreads common round numbers across the Eastside files.
export const eastShard = number => number % 1021;

// Shared search files cover both regions. Keep similar group sizes to the
// previous Eastside-only downloads even with twice as many address labels.
export const placeShard = number => number % 2861;

const direction = /^(N|NE|NW|S|SE|SW|E|W)$/;

function titleCase(street) {
  return street.replace(/[A-Z]+/g, word => direction.test(word)
    ? word : word[0] + word.slice(1).toLowerCase()).replace(/(\d)(St|Nd|Rd|Th)\b/g, s => s.toLowerCase());
}

export function candidates(text, number) {
  const addresses = new Map();
  for (const row of text.split('\n')) {
    if (parseInt(row, 10) !== number) continue;
    const [street, city, alias, zip, north, west, facts, covered] = row.split('\t');
    const point = [(-122000000 - Number(west)) / 1e6, (47000000 + Number(north)) / 1e6];
    if (!point.every(Number.isFinite)) throw Error('Invalid address point');
    const label = titleCase(street) + ', ' + (city ? city + ', ' : '') + ('WA ' + zip).trim();
    const key = normalize(label);
    const existing = addresses.get(key);
    if (existing) {
      // Multiple buildings can share one street address. Include all of them
      // in the existing boundary uncertainty check instead of guessing one.
      const distance = Math.hypot((point[0] - existing.point[0]) * 74000, (point[1] - existing.point[1]) * 111000);
      existing.covered=false;
      if (existing.facts !== facts) existing.facts = null;
      existing.accuracy = Math.max(existing.accuracy, distance);
    } else {
      addresses.set(key, { label, point, facts, covered:covered==='1', accuracy: 0, street: normalize(street), city: normalize(city), alias: normalize(alias), zip });
    }
  }
  return [...addresses.values()];
}

// Allow one insertion, deletion, substitution or adjacent transposition in a
// street name. Keep numbers, directions and street types out of typo matching.
const reserved = new Set(Object.values(abbreviations));
function oneTypo(a, b) {
  if (Math.abs(a.length - b.length) > 1 || reserved.has(a) || reserved.has(b) ||
      !/^[A-Z]{4,}$/.test(a) || !/^[A-Z]{4,}$/.test(b)) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  if (a.length > b.length) return a.slice(i + 1) === b.slice(i);
  if (b.length > a.length) return b.slice(i + 1) === a.slice(i);
  return a.slice(i + 1) === b.slice(i + 1) ||
    (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2));
}

// Only rank 0 can select an address without user confirmation.
function matchRank({ street, city, alias, zip }, words, completions, afterComma) {
  const parts = street.split(' ');
  if (parts[0] !== words[0]) return;
  let rank = 0;
  let index = 1;
  for (let i = 1; i < parts.length; i++) {
    const part = parts[i];
    const word = words[index];
    if (!word) return Math.max(rank, 1);
    if (word !== part) {
      if (index === words.length - 1 && (part.startsWith(word) || completions.includes(part))) {
        return Math.max(rank, 1);
      }
      if ((i === 1 || i === parts.length - 1) && direction.test(part) && !direction.test(word)) {
        rank = Math.max(rank, 2);
        continue;
      }
      if (part.replace(/^(\d+)(ST|ND|RD|TH)$/, '$1') === word) rank = Math.max(rank, 2);
      else if (rank !== 3 && oneTypo(part, word)) rank = 3;
      else if (rank !== 3 && index === words.length - 1 && part.length > word.length &&
               oneTypo(part.slice(0, word.length), word)) return 3;
      else return;
    }
    index++;
  }

  if (index === words.length) return rank;
  const suffix = words.slice(index).join(' ');
  if (!afterComma && direction.test(suffix)) return; // A street direction isn't a partial city or state.
  const endings = [city, alias, ''].flatMap(place =>
    [place, place + ' WA'].flatMap(part => [part.trim(), (part + ' ' + zip).trim()]));
  if (endings.includes(suffix)) return rank;
  if (endings.some(s => s.startsWith(suffix))) return Math.max(rank, 1);
}

export function matches(addresses, input) {
  const words = normalize(input).split(' ');
  const afterComma = /,\s*\w+\s*$/.test(input);
  // Keep the suggestion visible while typing a full word like "Southwest".
  const last = words.at(-1);
  const completions = Object.keys(abbreviations)
    .filter(word => word.startsWith(last)).map(word => abbreviations[word]);
  const groups = [[], [], [], []]; // exact, prefix, omitted direction or ordinal, typo
  for (const address of addresses) {
    const rank = matchRank(address, words, completions, afterComma);
    if (rank !== undefined) groups[rank].push({ ...address, exact: rank === 0 });
  }
  if (words.length === 1) {
    groups[1].sort((a, b) => Number(b.city === 'SEATTLE') - Number(a.city === 'SEATTLE'));
  }
  return groups.flat();
}
