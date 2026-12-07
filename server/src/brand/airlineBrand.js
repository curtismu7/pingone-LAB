// The family's fictional airline: the one place its name lives. Labs copy this file unchanged into
// server/src/brand/ and/or web/src/brand/ (pinned by brand.sha256) and read every brand string from it.
// A rename is an edit here, a re-pin and a re-copy; never a text edit in a lab.
// Spec: docs/specs/2026-12-05-pingair-brand.md. No dependencies; ES module for Node and Vite alike.

/** The airline. `name` is the full name (titles, first mention); `shortName` is for everyday use;
 *  `loyaltyProgram` names the miles account ("PingAir Miles account"). */
export const AIRLINE = Object.freeze({
  vertical: 'airlines',
  name: 'PingAir Airlines',
  shortName: 'PingAir',
  host: 'pingair',
  emailDomain: 'pingair.example',
  flightPrefix: 'PGA',
  loyaltyProgram: 'PingAir Miles',
});

const LOCAL_PART = /^[a-z0-9_-]+(\.[a-z0-9_-]+)*$/i;

/** A fictional email address at the airline: airlineEmail('emma.hartley') -> 'emma.hartley@pingair.example'. */
export function airlineEmail(localPart) {
  if (typeof localPart !== 'string' || localPart.length > 64 || !LOCAL_PART.test(localPart)) {
    throw new TypeError(`airlineEmail: bad local part ${JSON.stringify(localPart)}`);
  }
  return `${localPart}@${AIRLINE.emailDomain}`;
}

/** A flight number: flightNumber(101) -> 'PGA101'. */
export function flightNumber(n) {
  if (!Number.isInteger(n) || n < 1 || n > 9999) throw new TypeError(`flightNumber: bad number ${JSON.stringify(n)}`);
  return `${AIRLINE.flightPrefix}${n}`;
}

/**
 * Earlier airline names, loyalty programme and hosts. Matched case-sensitively as whole words by findRetiredNames,
 * so lowercase repo, folder, container and proxy-path names (airguard-LAB, /airguard/, aeroguard-agent-governance),
 * which are not brand text, do not count.
 */
export const RETIRED_AIRLINE_NAMES = Object.freeze([
  'AirGuard Airlines', 'AirGuard', 'AeroGuard Air', 'AeroGuard', 'Larkspur Air', 'Meridian Air', 'Meridian Journeys',
  'Skyline Air', 'Northwind Air', 'Contoso Air', 'Aurelia Airways', 'Mock Air', 'SkyMiles',
  'airguard.example', 'airguard-gateway.example', 'airguard-demo.invalid', 'airguard-dev-ed.example',
  'airguardairline.example', 'larkspur-air.example', 'larkspur-air', 'meridian-journeys.example',
]);

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const RETIRED_RE = new RegExp(`(?<![A-Za-z0-9])(${RETIRED_AIRLINE_NAMES.map(escape).join('|')})(?![A-Za-z0-9])`, 'g');

/** The retired names found in a text (rendered page, story, generated file), each once, in order of first match. */
export function findRetiredNames(text) {
  if (typeof text !== 'string') throw new TypeError('findRetiredNames: text must be a string');
  return [...new Set([...text.matchAll(RETIRED_RE)].map((m) => m[1]))];
}
