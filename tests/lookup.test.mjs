import test from 'node:test';
import assert from 'node:assert/strict';
import { houseNumber, candidates, matches } from '../docs/lookup.mjs';

const rows = [
  '400 BROAD ST\tSeattle\t\t98109\t620493\t349301',
  '400 BROADWAY E\tSeattle\t\t98102\t622143\t320670',
  '400 SW 152ND ST\tBurien\tSEATTLE\t98166\t467147\t339612',
  '400 4TH AVE W\tSeattle\t\t98119\t622478\t361589',
  '4000 4TH AVE\tSeattle\t\t98119\t622478\t361589',
].join('\n');
const addresses = candidates(rows, 400);

test('recognizes each digit as the house number is typed', () => {
  for (const prefix of ['4', '40', '400']) {
    assert.equal(houseNumber(prefix), Number(prefix));
    assert.ok(matches(addresses, prefix).every(item => !item.exact));
  }
  assert.equal(matches(addresses, '400').length, 4);
  assert.equal(houseNumber(''), null);
  assert.equal(houseNumber('4000000'), null);
  assert.equal(houseNumber(' 400 '), 400);
  assert.equal(houseNumber('400 Broad St'), 400);
  assert.equal(houseNumber('Seattle'), null);
});

test('a bare house number shows Seattle suggestions first without excluding nearby cities', () => {
  const found = matches(addresses, '400');
  assert.deepEqual(found.map(item => item.city), ['SEATTLE', 'SEATTLE', 'SEATTLE', 'BURIEN']);
  assert.equal(matches(addresses, '400 SW')[0].city, 'BURIEN');
});

test('matches full street names, apartment numbers and ZIP+4', () => {
  const [match] = matches(addresses, '400 Broad Street, Apt 5, Seattle, WA 98109-1234');
  assert.equal(match.label, '400 Broad St, Seattle, WA 98109');
  assert.equal(match.exact, true);
  assert.deepEqual(match.point, [-122.349301, 47.620493]);
});

test('does not silently choose a partial or ambiguous match', () => {
  const partial = matches(addresses, '400 broad');
  assert.equal(partial.length, 2);
  assert.ok(partial.every(a => !a.exact));
  assert.equal(matches(addresses, '400 4th Avenue')[0].exact, false);
});

test('accepts a postal city and spelled-out directions', () => {
  assert.equal(matches(addresses, '400 Southwest 152nd Street, Seattle WA')[0].exact, true);
  assert.equal(matches(addresses, '400 4th Avenue West')[0].exact, true);
});

test('does not ignore conflicting city or ZIP information', () => {
  assert.deepEqual(matches(addresses, '400 Broad St, Tacoma'), []);
  assert.deepEqual(matches(addresses, '400 Broad St 98102'), []);
  assert.deepEqual(matches(addresses, '4000 4th Ave'), []);
});

test('keeps street names beginning with a unit abbreviation', () => {
  const rows = candidates('400 NE STEVENS WAY\tSeattle\t\t98105\t660000\t310000', 400);
  assert.deepEqual(matches(rows, '400 NE STEWART WAY'), []);
});

test('keeps suggestions through partial directions and street suffixes', () => {
  const full = '400 Southwest 152nd Street';
  for (let length = 5; length <= full.length; length++) {
    const prefix = full.slice(0, length);
    const suggestion = matches(addresses, prefix).find(item => item.street === '400 SW 152ND ST');
    assert.ok(suggestion, prefix);
    if (prefix.endsWith('Southw') || prefix.endsWith('Str')) assert.equal(suggestion.exact, false);
  }
  assert.deepEqual(matches(addresses, '400 Southw 152nd St'), []);
  assert.deepEqual(matches(addresses, '400 Broad Strx'), []);
});

test('omitted directions need confirmation and still respect city and ZIP', () => {
  for (const q of ['400 152nd St', '400 152nd St Burien', '400 4th Ave Seattle WA 98119']) {
    const found = matches(addresses, q);
    assert.equal(found.length, 1, q);
    assert.equal(found[0].exact, false);
  }
  assert.deepEqual(matches(addresses, '400 152nd St Tacoma'), []);
  assert.deepEqual(matches(addresses, '400 4th Ave Seattle 98109'), []);
  assert.deepEqual(matches(addresses, '400 SE 152nd St'), []);
  assert.deepEqual(matches(addresses, '400 4th Ave E'), []);
});

test('accepts street numbers without ordinal endings only as suggestions', () => {
  assert.equal(matches(addresses, '400 4 Ave W')[0].exact, false);
  assert.equal(matches(addresses, '400 SW 152 St')[0].exact, false);
  assert.deepEqual(matches(addresses, '400 SW 153 St'), []);
  assert.deepEqual(matches(addresses, '401 4 Ave W'), []);
});

test('recognizes alternative street suffix abbreviations', () => {
  assert.equal(matches(addresses, '400 4th Av. W.')[0].exact, true);
  const a = candidates('185 E STEVENS WAY NE\tSeattle\t\t98195\t653229\t305908', 185);
  assert.equal(matches(a, '185 E. Stevens Wy. N.E.')[0].exact, true);
  assert.equal(matches(a, '185 Stevens Way Seattle WA 98195')[0].exact, false);
});

test('one street-name typo needs confirmation without relaxing other address fields', () => {
  for (const word of ['Braod', 'Brod', 'Brooad', 'Broat']) {
    const [item] = matches(addresses, '400 ' + word + ' St Seattle 98109');
    assert.equal(item.street, '400 BROAD ST');
    assert.equal(item.exact, false);
  }
  for (const input of ['400 Brxxd St', '400 Broad St Seattel', '400 Braod St 98119', '400 WW 152nd St']) {
    assert.deepEqual(matches(addresses, input), []);
  }
});

test('exact results precede prefixes and typo suggestions', () => {
  const options = candidates('400 BROOD\tSeattle\t\t98109\t620493\t349301\n' +
    '400 BROAD\tSeattle\t\t98109\t620493\t349302\n' + rows, 400);
  const found = matches(options, '400 Broad');
  assert.deepEqual(found.map(item => item.street), [
    '400 BROAD', '400 BROAD ST', '400 BROADWAY E', '400 BROOD',
  ]);
  assert.equal(found.filter(item => item.exact).length, 1);
});

test('a trailing W selects the west street instead of a partial Washington state suffix', () => {
  const options = candidates('400 4TH AVE\tSeattle\t\t98104\t602114\t328766\n' + rows, 400);
  const found = matches(options, '400 4 Av W');
  assert.deepEqual(found.map(item => item.street), ['400 4TH AVE W']);
  assert.ok(matches(options, '400 4th Ave WA 98104')[0].exact);
});

test('groups buildings sharing an address and keeps their spread as location uncertainty', () => {
  const campus = candidates([
    '400 EAST PARK WAY\tSeattle\t\t98109\t620493\t349301',
    '400 E PARK WAY\tSEATTLE\t\t98109\t621493\t349301',
    '400 E PARK WAY\tSeattle\t\t98102\t622493\t349301',
  ].join('\n'), 400);
  assert.equal(campus.length, 2);
  const hits = matches(campus, '400 E Park Way 98109');
  assert.equal(hits.length, 1);
  assert.ok(Math.abs(hits[0].accuracy - 111) < 1);
});

test('accepts MLK, M L King and full Martin Luther King Jr street names', () => {
  const street = candidates('100 MARTIN LUTHER KING JR WAY S\tSeattle\t\t98144\t601000\t305000', 100);
  for (const name of ['MLK', 'MLK Jr', 'M L King Jr', 'Martin Luther King Jr.']) {
    assert.equal(matches(street, '100 ' + name + ' Way S')[0]?.exact, true, name);
  }
  assert.ok(matches(street, '100 Martin Lu').length);
});

test('keeps suggestions visible while typing a city after a comma', () => {
  const found = matches(addresses, '400 Broad St, S');
  assert.equal(found[0]?.street, '400 BROAD ST');
  assert.equal(found[0].exact, false);
});

test('accepts pasted US addresses with split directions and a country suffix', () => {
  const campus = candidates('185 E STEVENS WAY NE\tSeattle\t\t98195\t653229\t305908', 185);
  for (const suffix of ['North East, Seattle, WA 98195, United States', 'N E, Seattle WA 98195 USA']) {
    assert.equal(matches(campus, '185 East Stevens Way ' + suffix)[0]?.exact, true);
  }
  assert.deepEqual(matches(campus, '185 E Stevens Way NE Seattle 98195 Canada'), []);
});

test('suggests a long street name while the user is still typing after a transposition', () => {
  const campus = candidates('185 E STEVENS WAY NE\tSeattle\t\t98195\t653229\t305908', 185);
  const found = matches(campus, '185 E Stevne');
  assert.equal(found[0]?.street, '185 E STEVENS WAY NE');
  assert.equal(found[0].exact, false);
});

test('retains route info but suppresses conflicting building results', () => {
  const first = '100 TEST ST\tSeattle\t\t98115\t650000\t320000\t111A213';
  const second = first.replace('650000','650050').replace('111A','222A');
  assert.equal(candidates(first,100)[0].facts,'111A213');
  assert.equal(candidates(first+'\n'+second,100)[0].facts,null);
});

test('only single points with prechecked coverage skip the City Light service map',()=>{
  const row=rows.split('\n')[0]+'\t333A7131\t1';
  assert.equal(candidates(row,400)[0].covered,true);
  assert.equal(candidates(rows,400)[0].covered,false);
  assert.equal(candidates(row+'\n'+row.replace('620493','620492'),400)[0].covered,false);
});
