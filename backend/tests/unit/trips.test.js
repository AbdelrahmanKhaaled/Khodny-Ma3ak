// Phase 04 pure logic: exact decimal arithmetic, proportional remaining price, rounding, exemption rule, policy port.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { toUnits, fromUnits, divRoundHalfUp, remainingFullPrice, unitQuote, DecimalFormatError } from '../../src/modules/trips/money.js';
import { decideCommission, loadFinancialFacts, createDisabledPublicationPolicy, createTestPublicationPolicy } from '../../src/modules/trips/publication-policy.js';
import { parseEnv } from '../../src/config/env.js';

describe('money: exact fixed-point arithmetic', () => {
  test('parses decimal strings exactly and rejects floats, negatives, excess precision and digits', () => {
    assert.equal(toUnits('300', 2), 30000n);
    assert.equal(toUnits('0.1', 2), 10n);
    assert.equal(toUnits('120.50', 2), 12050n);
    assert.equal(toUnits(7, 3), 7000n);
    assert.equal(fromUnits(toUnits('2.5', 3), 3), '2.500');
    assert.throws(() => toUnits(0.1, 2), DecimalFormatError); // JS float
    assert.throws(() => toUnits('-1', 2), DecimalFormatError);
    assert.throws(() => toUnits('1.234', 2), DecimalFormatError); // never silently rounded
    assert.throws(() => toUnits('1e3', 2), DecimalFormatError);
    assert.throws(() => toUnits('1234567890123', 2, 12), DecimalFormatError);
    assert.equal(fromUnits(5n, 2), '0.05');
  });

  test('half-up division and its edges', () => {
    assert.equal(divRoundHalfUp(5n, 2n), 3n);
    assert.equal(divRoundHalfUp(4n, 2n), 2n);
    assert.equal(divRoundHalfUp(1n, 3n), 0n);
    assert.equal(divRoundHalfUp(2n, 3n), 1n);
    assert.throws(() => divRoundHalfUp(1n, 0n), RangeError);
  });

  test('R-43: remaining full price is proportional to the baseline, never repeated subtraction', () => {
    // Worked example from the requirements: 3 seats for 300 EGP -> one seat allocated -> 200 EGP.
    assert.equal(remainingFullPrice({ baselineFullPrice: '300.00', baselineQty: '3', remainingQty: '2' }), '200.00');
    // 3 seats for 100: thirds are rounded ONCE from the baseline: 66.67 then 33.33 (not 66.67 - 33.33 chains).
    assert.equal(remainingFullPrice({ baselineFullPrice: '100.00', baselineQty: '3', remainingQty: '2' }), '66.67');
    assert.equal(remainingFullPrice({ baselineFullPrice: '100.00', baselineQty: '3', remainingQty: '1' }), '33.33');
    // half-up at exactly .005
    assert.equal(remainingFullPrice({ baselineFullPrice: '0.01', baselineQty: '2', remainingQty: '1' }), '0.01');
    // kilograms with 3 decimals
    assert.equal(remainingFullPrice({ baselineFullPrice: '150.00', baselineQty: '15.000', remainingQty: '7.500' }), '75.00');
    assert.equal(remainingFullPrice({ baselineFullPrice: '99.99', baselineQty: '7', remainingQty: '3' }), '42.85');
    // full capacity and zero remaining (no division by zero)
    assert.equal(remainingFullPrice({ baselineFullPrice: '300.00', baselineQty: '3', remainingQty: '3' }), '300.00');
    assert.equal(remainingFullPrice({ baselineFullPrice: '300.00', baselineQty: '3', remainingQty: '0' }), '0.00');
    assert.throws(() => remainingFullPrice({ baselineFullPrice: '300.00', baselineQty: '0', remainingQty: '0' }), RangeError);
    assert.throws(() => remainingFullPrice({ baselineFullPrice: '300.00', baselineQty: '3', remainingQty: '4' }), RangeError);
    // the sum of independently rounded parts is not used anywhere: each value comes from the baseline
    const steps = ['3', '2', '1', '0'].map((r) => remainingFullPrice({ baselineFullPrice: '100.00', baselineQty: '3', remainingQty: r }));
    assert.deepEqual(steps, ['100.00', '66.67', '33.33', '0.00']);
  });

  test('unit quotes: unit price (4 dp) x quantity (3 dp), rounded once to 2 dp', () => {
    assert.equal(unitQuote({ unitPrice: '60', quantity: '2' }), '120.00');
    assert.equal(unitQuote({ unitPrice: '12.3456', quantity: '1.5' }), '18.52'); // 18.5184
    assert.equal(unitQuote({ unitPrice: '0.0050', quantity: '1' }), '0.01'); // 0.005 half-up
    assert.equal(unitQuote({ unitPrice: '9999999999.9999', quantity: '9999999.999' }), '99999999989999000.00');
  });
});

describe('commission exemption rule (R-30, R-31, DEC-B1 as a policy input)', () => {
  const dep = new Date('2027-01-10T08:00:00Z');
  const arr = new Date('2027-01-10T20:00:00Z');
  const sub = (validUntil, eligible = true) => ({ ref: 'sub-1', validFrom: new Date('2027-01-01T00:00:00Z'), validUntil: new Date(validUntil), eligible });
  const facts = (basis, subscription) => ({ boundaryBasis: basis, commissionPolicyVersion: 1, debtPolicyVersion: 1, debtBlocked: false, subscription });

  test('covered schedule is exempt; uncovered, ineligible or missing subscription pays normal commission', () => {
    assert.equal(decideCommission(facts('DEPARTURE', sub('2027-02-01T00:00:00Z')), { departureAt: dep, arrivalAt: arr }).reason, 'SUBSCRIPTION_COVERS');
    assert.equal(decideCommission(facts('DEPARTURE', sub('2027-01-05T00:00:00Z')), { departureAt: dep, arrivalAt: arr }).reason, 'SUBSCRIPTION_NOT_COVERING_SCHEDULE');
    assert.equal(decideCommission(facts('DEPARTURE', sub('2027-02-01T00:00:00Z', false)), { departureAt: dep, arrivalAt: arr }).reason, 'SUBSCRIPTION_NOT_ELIGIBLE');
    const none = decideCommission(facts('DEPARTURE', null), { departureAt: dep, arrivalAt: arr });
    assert.deepEqual([none.isExempt, none.reason, none.subscriptionRef], [false, 'NO_SUBSCRIPTION', null]);
  });

  test('the boundary basis decides trips that end after the subscription expires', () => {
    const s = sub('2027-01-10T12:00:00Z'); // expires between departure and arrival
    const byDeparture = decideCommission(facts('DEPARTURE', s), { departureAt: dep, arrivalAt: arr });
    const byArrival = decideCommission(facts('ARRIVAL', s), { departureAt: dep, arrivalAt: arr });
    assert.equal(byDeparture.isExempt, true);
    assert.equal(byDeparture.boundaryAt, dep);
    assert.equal(byArrival.isExempt, false);
    assert.equal(byArrival.boundaryAt, arr);
    // inclusive boundary
    assert.equal(decideCommission(facts('DEPARTURE', sub(dep.toISOString())), { departureAt: dep, arrivalAt: arr }).isExempt, true);
  });

  test('provider port fails closed: disabled, thrown, malformed and invalid answers are "unavailable"', async () => {
    assert.deepEqual((await loadFinancialFacts(createDisabledPublicationPolicy(), null, {})).available, false);
    const t = createTestPublicationPolicy(null);
    assert.equal((await loadFinancialFacts(t, null, { captainId: 'c' })).available, false);
    t.set({ boundaryBasis: 'DEPARTURE', debtBlocked: false, subscription: null }); // versions missing
    assert.equal((await loadFinancialFacts(t, null, { captainId: 'c' })).available, false);
    t.set({ ...facts('MIDPOINT', null) });
    assert.equal((await loadFinancialFacts(t, null, { captainId: 'c' })).available, false);
    t.set(facts('DEPARTURE', { ref: 's', validFrom: '2027-02-01T00:00:00Z', validUntil: '2027-01-01T00:00:00Z', eligible: true }));
    assert.equal((await loadFinancialFacts(t, null, { captainId: 'c' })).available, false);
    t.set(() => { throw new Error('boom'); });
    assert.equal((await loadFinancialFacts(t, null, { captainId: 'c' })).available, false);
    t.set(facts('ARRIVAL', null));
    const ok = await loadFinancialFacts(t, null, { captainId: 'c' });
    assert.equal(ok.available, true);
    assert.equal(ok.facts.boundaryBasis, 'ARRIVAL');
  });
});

describe('currency configuration (DEC-B11 pending)', () => {
  test('EGP is the configurable default; the default must be supported', () => {
    const env = parseEnv({ NODE_ENV: 'test' });
    assert.deepEqual(env.SUPPORTED_CURRENCIES, ['EGP']);
    assert.equal(env.DEFAULT_CURRENCY, 'EGP');
    assert.deepEqual(parseEnv({ NODE_ENV: 'test', SUPPORTED_CURRENCIES: 'EGP,SAR', DEFAULT_CURRENCY: 'SAR' }).SUPPORTED_CURRENCIES, ['EGP', 'SAR']);
    assert.throws(() => parseEnv({ NODE_ENV: 'test', DEFAULT_CURRENCY: 'USD' }));
    assert.throws(() => parseEnv({ NODE_ENV: 'test', SUPPORTED_CURRENCIES: 'egp' }));
  });
});
