// Pure helpers for the HEAP track analysis. No I/O.
//
// V8 stores a JS Map or Set in an OrderedHashTable: a FixedArray holding
// three header slots (elements, deleted, buckets), capacity / 2 buckets and
// capacity entries of (key, value, chain) for a Map. With pointer compression
// each slot is 4 bytes and the FixedArray header (map, length) is 8 bytes.
const HEADER_BYTES = 8;
const SLOT_BYTES = 4;
const HEADER_SLOTS = 3;

/** Shallow bytes of an OrderedHashMap backing table with the given capacity. */
export function orderedHashMapBytes(capacity, entrySize = 3) {
  return HEADER_BYTES + SLOT_BYTES * (HEADER_SLOTS + capacity / 2 + capacity * entrySize);
}

/** Inverse of orderedHashMapBytes. Returns null when the size is not a table. */
export function orderedHashMapCapacity(bytes, entrySize = 3) {
  const slots = (bytes - HEADER_BYTES) / SLOT_BYTES - HEADER_SLOTS;
  const capacity = slots / (entrySize + 0.5);
  return Number.isInteger(capacity) && capacity > 0 && (capacity & (capacity - 1)) === 0
    ? capacity
    : null;
}

/**
 * Capacity after one insertion, following V8 OrderedHashTable
 * EnsureCapacityForAdding: a full table rehashes in place when at least half
 * of its slots are deleted entries, otherwise it doubles. Deletion shrinks
 * the table to half once live entries fall below a quarter of capacity
 * (MapPrototypeDelete: elements < buckets / 2).
 */
export function simulateOrderedHash(operations, capacity = 4) {
  let live = 0;
  let deleted = 0;
  const capacities = [];
  for (const op of operations) {
    if (op === 'add') {
      if (live + deleted >= capacity) {
        if (deleted < capacity >> 1) capacity <<= 1;
        deleted = 0;
      }
      live++;
    } else {
      live--;
      deleted++;
      if (capacity > 4 && live < capacity >> 2) {
        capacity >>= 1;
        deleted = 0;
      }
    }
    capacities.push(capacity);
  }
  return { capacity, live, deleted, capacities };
}
